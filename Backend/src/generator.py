import os
import requests

class Generator:
    def __init__(self, modele=None):
        self.modele = modele or os.getenv("OLLAMA_MODEL", "gemma3:1b")
        self.url = os.getenv("OLLAMA_URL", "http://localhost:11434/api/generate")
        self.timeout = int(os.getenv("OLLAMA_TIMEOUT", "60"))

    @staticmethod
    def _regrouper_documents(documents: list, max_articles: int = 3) -> list:
        """Regroupe les fragments par numéro d'article et conserve au plus max_articles distincts."""
        regroupes = []
        index_par_num = {}

        for doc in documents:
            meta = doc.get("meta", {})
            num = str(meta.get("numero_article", "")).strip()
            texte = doc.get("texte", "").strip()
            if not texte:
                continue

            if num and num in index_par_num:
                existant = regroupes[index_par_num[num]]
                if texte not in existant["texte"]:
                    existant["texte"] = f"{existant['texte']}\n{texte}"
            else:
                if len(regroupes) >= max_articles:
                    continue
                index_par_num[num] = len(regroupes)
                regroupes.append({
                    **doc,
                    "texte": texte,
                    "meta": dict(meta),
                })

        return regroupes

    @staticmethod
    def _formater_numeros(numeros: list[str], is_en: bool = False) -> str:
        if not numeros:
            return ""
        if len(numeros) == 1:
            return numeros[0]
        sep_fin = " and " if is_en else " et "
        if len(numeros) == 2:
            return f"{numeros[0]}{sep_fin}{numeros[1]}"
        return ", ".join(numeros[:-1]) + (f", and {numeros[-1]}" if is_en else f" et {numeros[-1]}")

    @staticmethod
    def _construire_prompt(question: str, docs_contexte: list, is_en: bool) -> str:
        contexte = "\n\n".join(
            f"=== ARTICLE {d['meta']['numero_article']} ({d['meta'].get('titre_article', '')}) ===\n{d['texte'].strip()}"
            for d in docs_contexte
        )
        multi = len(docs_contexte) > 1
        nums_str = ", ".join(str(d["meta"]["numero_article"]) for d in docs_contexte)

        if is_en:
            consigne_fusion = (
                f"3. You are given {len(docs_contexte)} articles ({nums_str}). Do NOT summarize only the first article: "
                "cross-reference and synthesize ALL relevant articles above into one cohesive, structured answer "
                "(e.g., definitions, penalties/fines/imprisonment, and complementary conditions or exceptions), explicitly citing each article used. "
                "Ignore any article extract that does not contribute to answering the question."
                if multi else
                f"3. Explicitly cite the article number (e.g. \"According to Article {docs_contexte[0]['meta']['numero_article']} of the Benin Digital Code...\")."
            )
            return f"""You are the official legal assistant dedicated exclusively to the Digital Code of the Republic of Benin (Law No. 2017-20 as amended).

The official legal articles below are provided in French (the official legal language of the Republic of Benin):
{contexte}

Strict Instructions:
1. You MUST formulate the ENTIRE answer in English. Do NOT output raw French paragraphs.
2. Translate, explain, and summarize the relevant legal provisions, obligations, and penalties into fluent, natural English.
{consigne_fusion}
4. Do NOT invent anything outside the provided articles. If the user's question does NOT relate to the Benin Digital Code, or if the provided articles do not contain the answer, you MUST reply ONLY with: "HORS_PERIMETRE".

Question: {question}
Official legal answer in English:"""

        consigne_fusion = (
            f"2. Tu disposes de {len(docs_contexte)} articles ({nums_str}). Ne te limite pas au premier article : "
            "croise et fusionne les dispositions de TOUS les articles pertinents ci-dessus dans une synthèse claire, cohérente et structurée "
            "(ex. définition ou principe, peines d'emprisonnement et amendes, conditions ou précisions complémentaires), en citant expressément chaque numéro d'article utilisé. "
            "Si l'un des extraits n'est pas pertinent pour la question, ignore-le simplement sans l'inventer."
            if multi else
            f"2. Cite expressément le numéro de l'article utilisé (ex. « Selon l'article {docs_contexte[0]['meta']['numero_article']} du Code du Numérique... »)."
        )
        return f"""Tu es l'assistant conversationnel intelligent expert du Code du Numérique de la République du Bénin (Loi N° 2017-20 modifiée).

Voici les extraits officiels applicables :
{contexte}

Consignes strictes :
1. Réponds à la question en te basant rigoureusement et exclusivement sur ces extraits juridiques officiels.
{consigne_fusion}
3. N'invente aucune information absente des extraits. Si la question de l'usager NE concerne PAS le Code du Numérique béninois, ou si les articles ci-dessus ne permettent absolument pas d'y répondre (par exemple pour des questions de géographie mondiale, cuisine, sport, divertissement ou politique étrangère), réponds STRICTEMENT et UNIQUEMENT : "HORS_PERIMETRE".

Question : {question}
Réponse juridique :"""

    def generer_secours(self, documents: list, is_en: bool = False) -> str:
        """Formate une réponse de secours fiable couvrant jusqu'à 3 articles pertinents."""
        if not documents:
            return "HORS_PERIMETRE"

        doc_principal = documents[0]
        score_reranker = doc_principal.get("score_reranker", 1.0)
        score_dense = doc_principal.get("score_dense", 1.0)

        # Si le score de pertinence est insuffisant (recherche thématique ayant échoué), on ne renvoie pas un article au hasard
        if "score_reranker" in doc_principal and score_reranker < 0.2 and score_dense < 0.60:
            return "HORS_PERIMETRE"

        docs_secours = self._regrouper_documents(documents, max_articles=3)
        if not docs_secours:
            return "HORS_PERIMETRE"

        if len(docs_secours) == 1:
            d = docs_secours[0]
            num = d["meta"]["numero_article"]
            titre = d["meta"].get("titre_article", "").strip()
            entete = f"Article {num}" + (f" ({titre})" if titre else "")
            if is_en:
                return f"According to {entete} of the Benin Digital Code:\n\n{d['texte']}"
            return f"Selon l'{entete} du Code du Numérique :\n\n{d['texte']}"

        numeros = [str(d["meta"]["numero_article"]) for d in docs_secours]
        liste_nums = self._formater_numeros(numeros, is_en=is_en)
        sections = []
        for d in docs_secours:
            num = d["meta"]["numero_article"]
            titre = d["meta"].get("titre_article", "").strip()
            entete = f"**Article {num}**" + (f" ({titre})" if titre else "")
            sections.append(f"{entete} :\n{d['texte']}")

        corps = "\n\n".join(sections)
        if is_en:
            return f"According to Articles {liste_nums} of the Benin Digital Code:\n\n{corps}"
        return f"Selon les articles {liste_nums} du Code du Numérique :\n\n{corps}"

    def generer(self, question: str, documents: list, langue: str = "fr") -> str:
        is_en = (langue == "en") or ("in english" in question.lower()) or ("english" in question.lower())

        if not documents:
            return "This information was not found in the Benin Digital Code." if is_en else "Je ne trouve pas cette information dans le code du numérique."

        # Regrouper et conserver jusqu'aux 3 meilleurs articles distincts pour permettre une véritable fusion multi-articles
        docs_contexte = self._regrouper_documents(documents, max_articles=3)
        if not docs_contexte:
            return "This information was not found in the Benin Digital Code." if is_en else "Je ne trouve pas cette information dans le code du numérique."

        prompt = self._construire_prompt(question, docs_contexte, is_en)

        try:
            reponse = requests.post(
                self.url,
                json={
                    "model": self.modele,
                    "prompt": prompt,
                    "stream": False,
                    "keep_alive": "30m",
                    "options": {
                        "temperature": 0.1,
                        "num_predict": 450,
                        "num_ctx": 3072,
                    }
                },
                timeout=(5, self.timeout)
            )

            if reponse.status_code == 200:
                texte_rep = reponse.json().get("response", "").strip()
                if texte_rep:
                    return texte_rep
            else:
                print(f"[Avertissement] Ollama a répondu avec le statut HTTP {reponse.status_code} : {reponse.text}")
        except Exception as e:
            print(f"[Avertissement] Ollama inaccessible ou délai dépassé : {e}")

        return self.generer_secours(docs_contexte, is_en=is_en)