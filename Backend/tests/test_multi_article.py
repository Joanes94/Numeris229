import os
import sys
import unittest
from unittest.mock import MagicMock, patch

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

from generator import Generator
from pipeline import Pipeline


def _doc(num: str, titre: str, texte: str, score_reranker: float = 1.5, score_dense: float = 0.85):
    return {
        "texte": texte,
        "meta": {"numero_article": num, "titre_article": titre},
        "score_reranker": score_reranker,
        "score_dense": score_dense,
        "score_sparse": 0.4,
    }


class TestMultiArticleSynthesis(unittest.TestCase):
    def test_regroupement_fusionne_fragments_et_garde_3_articles(self):
        docs = [
            _doc("458", "Diffamation", "Alinéa 1 sur la diffamation."),
            _doc("458", "Diffamation", "Alinéa 2 sur les peines."),
            _doc("459", "Injure", "Peines pour injure numérique."),
            _doc("460", "Récidive", "Peines doublées en cas de récidive."),
            _doc("461", "Prescription", "Délai de prescription."),
        ]
        regroupes = Generator._regrouper_documents(docs, max_articles=3)
        self.assertEqual([d["meta"]["numero_article"] for d in regroupes], ["458", "459", "460"])
        self.assertIn("Alinéa 1", regroupes[0]["texte"])
        self.assertIn("Alinéa 2", regroupes[0]["texte"])

    def test_generer_envoie_les_3_articles_au_llm(self):
        gen = Generator()
        docs = [
            _doc("458", "Diffamation", "Peine principale."),
            _doc("459", "Aggravation", "Circonstances aggravantes."),
            _doc("460", "Amende", "Amende complémentaire."),
        ]

        mock_resp = MagicMock()
        mock_resp.status_code = 200
        mock_resp.json.return_value = {
            "response": "Selon les articles 458, 459 et 460 du Code du Numérique, la diffamation est punie..."
        }

        with patch("generator.requests.post", return_value=mock_resp) as mock_post:
            rep = gen.generer("Quelles sont les peines pour diffamation numérique ?", docs, langue="fr")

        self.assertIn("458", rep)
        self.assertIn("459", rep)
        self.assertIn("460", rep)
        payload = mock_post.call_args.kwargs["json"]
        prompt = payload["prompt"]
        self.assertIn("=== ARTICLE 458", prompt)
        self.assertIn("=== ARTICLE 459", prompt)
        self.assertIn("=== ARTICLE 460", prompt)
        self.assertIn("croise et fusionne", prompt)
        self.assertGreaterEqual(payload["options"]["num_ctx"], 3072)
        self.assertGreaterEqual(payload["options"]["num_predict"], 450)

    def test_generer_secours_combine_les_3_articles_si_ollama_indisponible(self):
        gen = Generator()
        docs = [
            _doc("458", "Diffamation", "Emprisonnement de six mois."),
            _doc("459", "Aggravation", "Peine portée à un an."),
            _doc("460", "Amende", "Amende de cinq millions."),
        ]

        with patch("generator.requests.post", side_effect=ConnectionError("Ollama down")):
            rep = gen.generer("Quelles sont les peines pour diffamation numérique ?", docs, langue="fr")

        self.assertTrue(rep.startswith("Selon les articles 458, 459 et 460 du Code du Numérique"))
        self.assertIn("**Article 458**", rep)
        self.assertIn("**Article 459**", rep)
        self.assertIn("**Article 460**", rep)

    def test_pipeline_fusion_multi_articles_et_prefixe_pluriel(self):
        pipe = Pipeline.__new__(Pipeline)
        pipe.retriever = MagicMock()
        pipe.retriever.vocabulaire_corpus = {"peines", "diffamation", "numerique", "numérique"}
        pipe.retriever.chunks_par_numero = {}
        pipe.retriever.rechercher.return_value = [
            _doc("458", "Diffamation", "Texte 458", score_reranker=2.0),
            _doc("459", "Aggravation", "Texte 459", score_reranker=1.5),
            _doc("460", "Amende", "Texte 460", score_reranker=1.1),
        ]
        pipe.reranker = MagicMock()
        pipe.reranker.reclasser.return_value = pipe.retriever.rechercher.return_value

        gen = Generator()
        mock_resp = MagicMock()
        mock_resp.status_code = 200
        mock_resp.json.return_value = {
            "response": "La diffamation en ligne entraîne de l'emprisonnement et des amendes."
        }
        pipe.generator = gen

        with patch("generator.requests.post", return_value=mock_resp):
            res = pipe.repondre("Quelles sont les peines pour diffamation numérique ?", langue="fr")

        self.assertEqual(len(res["sources"]), 3)
        self.assertTrue(res["reponse"].startswith("Selon les articles 458, 459 et 460 du Code du Numérique"))


if __name__ == "__main__":
    unittest.main()
