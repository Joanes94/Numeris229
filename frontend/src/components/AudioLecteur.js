"use client";

import React, { useState, useEffect, useRef, useCallback } from "react";
import { Volume2, Pause, Play, Square } from "lucide-react";
import { useLanguage } from "./LanguageContext";

const EVENT_NOUVELLE_LECTURE = "numeris229-tts-start";

/**
 * Nettoie le texte Markdown et développe les abréviations juridiques.
 */
function preparerTextePourAudio(texteBrut, estAnglais = false) {
  if (!texteBrut) return "";

  let texte = texteBrut
    // Nettoyer les balises Markdown et caractères de formatage
    .replace(/#{1,6}\s+/g, "")
    .replace(/\*\*(.*?)\*\*/g, "$1")
    .replace(/\*(.*?)\*/g, "$1")
    .replace(/_{1,2}(.*?)_{1,2}/g, "$1")
    .replace(/\[(.*?)\]\((.*?)\)/g, "$1")
    .replace(/`{1,3}(.*?)`{1,3}/g, "$1")
    // Puces en début de ligne uniquement (sans casser les mots composés ni 2017-20)
    .replace(/(^|\n)\s*[•\-*]\s+/g, "$1")
    .replace(/\n+/g, ". ")
    .replace(/\.{2,}/g, ".")
    .replace(/\s{2,}/g, " ")
    .trim();

  if (estAnglais) {
    texte = texte
      .replace(/\bSelon l'article\b/gi, "According to Article")
      .replace(/\bSelon les articles\b/gi, "According to Articles")
      .replace(/\bD'après l'article\b/gi, "Under Article")
      .replace(/\bdu Code du Numérique\b/gi, "of the Benin Digital Code")
      .replace(/\bCode du Numérique\b/gi, "Digital Code")
      .replace(/\bLivre préliminaire\b/gi, "Preliminary Book")
      .replace(/\bLivre I\b/gi, "Book One")
      .replace(/\bLivre II\b/gi, "Book Two")
      .replace(/\bLivre III\b/gi, "Book Three")
      .replace(/\bLivre IV\b/gi, "Book Four")
      .replace(/\bLivre V\b/gi, "Book Five")
      .replace(/\bLivre VI\b/gi, "Book Six")
      .replace(/\bArt\.\s*(\d+)/gi, "Article $1")
      .replace(/\bAl\.\s*(\d+)/gi, "paragraph $1")
      .replace(/\balinéa\s*(\d+)/gi, "paragraph $1")
      .replace(/\bN°\s*(\d+)/gi, "Number $1")
      .replace(/\best puni d'un emprisonnement de\b/gi, "shall be punished by imprisonment of")
      .replace(/\best punie d'un emprisonnement de\b/gi, "shall be punished by imprisonment of")
      .replace(/\bà une amende de\b/gi, "and a fine of")
      .replace(/\bmillions de francs CFA\b/gi, "million CFA francs")
      .replace(/\bfrancs CFA\b/gi, "CFA francs")
      .replace(/\bFCFA\b/gi, "CFA francs")
      .replace(/\btoute personne qui\b/gi, "any person who")
      .replace(/\bsans droit\b/gi, "without authorization")
      .replace(/\bdonnées à caractère personnel\b/gi, "personal data")
      .replace(/\bresponsable du traitement\b/gi, "data controller")
      .replace(/\bautorité de protection\b/gi, "data protection authority")
      .replace(/\bcybercriminalité\b/gi, "cybercrime");
  } else {
    texte = texte
      .replace(/\bArt\.\s*(\d+)/gi, "Article $1")
      .replace(/\bAl\.\s*(\d+)/gi, "alinéa $1")
      .replace(/\bN°\s*(\d+)/gi, "numéro $1")
      .replace(/\bFCFA\b/gi, "francs CFA");
  }

  return texte;
}

/**
 * Découpe un texte long en segments courts (<= maxLongueur caractères)
 * pour éviter la coupure silencieuse de Web Speech API sur Chromium/Edge.
 */
function decouperTexteEnSegments(texte, maxLongueur = 180) {
  if (!texte) return [];
  const phrases = texte.split(/(?<=[.!?;:])\s+/);
  const segments = [];

  for (const phrase of phrases) {
    const p = phrase.trim();
    if (!p) continue;
    if (p.length <= maxLongueur) {
      segments.push(p);
      continue;
    }

    // Découpage secondaire sur les virgules puis sur les espaces
    const sousParties = p.split(/(?<=,)\s+/);
    let tampon = "";

    for (const partie of sousParties) {
      if (partie.length > maxLongueur) {
        if (tampon) {
          segments.push(tampon.trim());
          tampon = "";
        }
        const mots = partie.split(/\s+/);
        for (const mot of mots) {
          if ((tampon + " " + mot).trim().length > maxLongueur) {
            if (tampon) segments.push(tampon.trim());
            tampon = mot;
          } else {
            tampon = tampon ? `${tampon} ${mot}` : mot;
          }
        }
      } else if ((tampon + " " + partie).trim().length > maxLongueur) {
        if (tampon) segments.push(tampon.trim());
        tampon = partie;
      } else {
        tampon = tampon ? `${tampon} ${partie}` : partie;
      }
    }

    if (tampon.trim()) {
      segments.push(tampon.trim());
    }
  }

  return segments;
}

export default function AudioLecteur({
  texte,
  className = "",
  compact = true,
  label = "",
  autoLire = false,
  onAutoLireDemarre = null,
}) {
  const { langue, t } = useLanguage();
  const [supporte, setSupporte] = useState(false);
  const [etat, setEtat] = useState("idle"); // "idle" | "playing" | "paused"
  const [voixDisponibles, setVoixDisponibles] = useState([]);

  const instanceIdRef = useRef(`tts-${Math.random().toString(36).slice(2)}`);
  const sessionIdRef = useRef(0);
  const segmentsRef = useRef([]);
  const segmentIndexRef = useRef(0);
  const utteranceRef = useRef(null);
  const intervalResumeRef = useRef(null);
  const voixParamsRef = useRef({ codeLangue: "fr-FR", voix: null });
  const etatRef = useRef("idle");
  const autoLuPourTexteRef = useRef("");

  const majEtat = useCallback((nouvelEtat) => {
    etatRef.current = nouvelEtat;
    setEtat(nouvelEtat);
  }, []);

  const nettoyerMinuterie = useCallback(() => {
    if (intervalResumeRef.current) {
      clearInterval(intervalResumeRef.current);
      intervalResumeRef.current = null;
    }
  }, []);

  /**
   * Arrête immédiatement la synthèse vocale et réinitialise la file.
   */
  const arreterLecture = useCallback(() => {
    sessionIdRef.current += 1;
    segmentsRef.current = [];
    segmentIndexRef.current = 0;
    utteranceRef.current = null;
    nettoyerMinuterie();

    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      try {
        window.speechSynthesis.cancel();
      } catch (e) {
        console.warn("Erreur arrêt synthèse vocale :", e);
      }
    }
    majEtat("idle");
  }, [majEtat, nettoyerMinuterie]);

  /**
   * Sélectionne une voix authentique avec l'accent adéquat (US/UK ou FR).
   */
  const determinerLangueEtVoix = useCallback((texteBrut) => {
    const liste =
      typeof window !== "undefined" && window.speechSynthesis
        ? window.speechSynthesis.getVoices()
        : voixDisponibles;

    const texteMin = (texteBrut || "").toLowerCase();
    const motsEn = [
      "according", "digital", "shall", "under", "punished", "fine",
      "rights", "republic of benin", "penalty", "imprisonment", "offense", "cybercrime"
    ];
    const motsFr = [
      "selon", "numérique", "les", "des", "dans", "pour", "est puni",
      "données", "république du bénin", "peine", "amende", "emprisonnement", "alinéa",
      "béninois", "disposition", "protection", "infraction"
    ];

    let scoreEn = 0;
    let scoreFr = 0;
    motsEn.forEach((w) => {
      if (new RegExp(`\\b${w}\\b`, "i").test(texteMin)) scoreEn++;
    });
    motsFr.forEach((w) => {
      if (new RegExp(`\\b${w}\\b`, "i").test(texteMin)) scoreFr++;
    });

    const estAnglais = scoreEn > scoreFr || (langue === "en" && scoreFr === 0);

    if (estAnglais) {
      const preferenceNomsEn = [
        "google us english", "google uk english female", "google uk english male",
        "natural", "jenny", "guy", "aria", "david", "zira", "mark", "george", "susan", "hazel"
      ];
      const voixEn = liste.filter((v) => v.lang && v.lang.toLowerCase().startsWith("en"));

      for (const pref of preferenceNomsEn) {
        const v = voixEn.find((item) => item.name && item.name.toLowerCase().includes(pref));
        if (v) return { codeLangue: v.lang || "en-US", voix: v, estAnglais: true };
      }

      const vUs = voixEn.find((item) => item.lang.toLowerCase().includes("en-us") || item.lang.toLowerCase().includes("en_us"));
      if (vUs) return { codeLangue: "en-US", voix: vUs, estAnglais: true };

      const vGb = voixEn.find((item) => item.lang.toLowerCase().includes("en-gb") || item.lang.toLowerCase().includes("en_gb"));
      if (vGb) return { codeLangue: "en-GB", voix: vGb, estAnglais: true };

      if (voixEn.length > 0) return { codeLangue: voixEn[0].lang, voix: voixEn[0], estAnglais: true };
      return { codeLangue: "en-US", voix: null, estAnglais: true };
    }

    const preferenceNomsFr = [
      "google français", "natural", "hortense", "paul", "denise", "henri", "julie", "celine"
    ];
    const voixFr = liste.filter((v) => v.lang && v.lang.toLowerCase().startsWith("fr"));

    for (const pref of preferenceNomsFr) {
      const v = voixFr.find((item) => item.name && item.name.toLowerCase().includes(pref));
      if (v) return { codeLangue: v.lang || "fr-FR", voix: v, estAnglais: false };
    }

    if (voixFr.length > 0) return { codeLangue: voixFr[0].lang, voix: voixFr[0], estAnglais: false };
    return { codeLangue: "fr-FR", voix: null, estAnglais: false };
  }, [langue, voixDisponibles]);

  const lireSegmentCourant = useCallback((sessionId) => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    if (sessionIdRef.current !== sessionId) return;

    const index = segmentIndexRef.current;
    const segments = segmentsRef.current;
    if (index >= segments.length) {
      utteranceRef.current = null;
      nettoyerMinuterie();
      majEtat("idle");
      return;
    }

    const { codeLangue, voix } = voixParamsRef.current;
    const utterance = new SpeechSynthesisUtterance(segments[index]);
    utterance.lang = codeLangue;
    utterance.rate = 1.0;
    utterance.pitch = 1.0;
    if (voix) {
      utterance.voice = voix;
    }

    utteranceRef.current = utterance;

    utterance.onend = () => {
      if (sessionIdRef.current !== sessionId) return;
      segmentIndexRef.current += 1;
      lireSegmentCourant(sessionId);
    };

    utterance.onerror = (e) => {
      if (sessionIdRef.current !== sessionId) return;
      if (e.error !== "canceled" && e.error !== "interrupted" && e.error !== "not-allowed") {
        console.warn("Synthèse vocale :", e.error || e);
      }
      utteranceRef.current = null;
      nettoyerMinuterie();
      majEtat("idle");
    };

    try {
      window.speechSynthesis.speak(utterance);
    } catch (e) {
      console.warn("Impossible de lancer la synthèse vocale :", e);
      nettoyerMinuterie();
      majEtat("idle");
    }
  }, [majEtat, nettoyerMinuterie]);

  const demarrerLecture = useCallback(() => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    if (!texte) return;

    // Prévenir les autres lecteurs de la page qu'une nouvelle lecture démarre
    window.dispatchEvent(new CustomEvent(EVENT_NOUVELLE_LECTURE, { detail: instanceIdRef.current }));

    const sessionId = sessionIdRef.current + 1;
    sessionIdRef.current = sessionId;
    nettoyerMinuterie();

    try {
      window.speechSynthesis.cancel();
    } catch (e) {
      // Ignorer
    }

    const { codeLangue, voix, estAnglais } = determinerLangueEtVoix(texte);
    const texteNettoye = preparerTextePourAudio(texte, estAnglais);
    const segments = decouperTexteEnSegments(texteNettoye);
    if (segments.length === 0) return;

    voixParamsRef.current = { codeLangue, voix };
    segmentsRef.current = segments;
    segmentIndexRef.current = 0;
    majEtat("playing");

    // Maintien actif sur navigateurs Chromium pour les segments longs
    intervalResumeRef.current = setInterval(() => {
      if (
        typeof window !== "undefined" &&
        etatRef.current === "playing" &&
        window.speechSynthesis.speaking &&
        !window.speechSynthesis.paused
      ) {
        window.speechSynthesis.resume();
      }
    }, 4000);

    setTimeout(() => {
      if (sessionIdRef.current === sessionId) {
        lireSegmentCourant(sessionId);
      }
    }, 60);
  }, [texte, determinerLangueEtVoix, lireSegmentCourant, majEtat, nettoyerMinuterie]);

  const mettreEnPause = useCallback(() => {
    if (typeof window !== "undefined" && window.speechSynthesis && etatRef.current === "playing") {
      window.speechSynthesis.pause();
      majEtat("paused");
    }
  }, [majEtat]);

  const reprendreLecture = useCallback(() => {
    if (typeof window !== "undefined" && window.speechSynthesis && etatRef.current === "paused") {
      window.speechSynthesis.resume();
      majEtat("playing");
    } else {
      demarrerLecture();
    }
  }, [demarrerLecture, majEtat]);

  // Initialisation de la Web Speech API et écoute d'autres lecteurs
  useEffect(() => {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      setSupporte(true);

      const chargerVoix = () => {
        try {
          const liste = window.speechSynthesis.getVoices();
          if (liste && liste.length > 0) {
            setVoixDisponibles(liste);
          }
        } catch (e) {
          console.warn("Erreur chargement voix :", e);
        }
      };

      chargerVoix();
      window.speechSynthesis.addEventListener?.("voiceschanged", chargerVoix);

      const onAutreLecture = (e) => {
        if (e.detail !== instanceIdRef.current && etatRef.current !== "idle") {
          sessionIdRef.current += 1;
          segmentsRef.current = [];
          segmentIndexRef.current = 0;
          utteranceRef.current = null;
          nettoyerMinuterie();
          majEtat("idle");
        }
      };
      window.addEventListener(EVENT_NOUVELLE_LECTURE, onAutreLecture);

      return () => {
        window.speechSynthesis.removeEventListener?.("voiceschanged", chargerVoix);
        window.removeEventListener(EVENT_NOUVELLE_LECTURE, onAutreLecture);
        arreterLecture();
      };
    }

    return () => {
      arreterLecture();
    };
  }, [arreterLecture, majEtat, nettoyerMinuterie]);

  // Arrêter uniquement lorsque le texte ou la langue change (et non quand `etat` change)
  useEffect(() => {
    if (etatRef.current !== "idle") {
      arreterLecture();
    }
  }, [texte, langue, arreterLecture]);

  // Déclenchement automatique pour les nouvelles réponses générées
  useEffect(() => {
    if (!supporte || !autoLire || !texte) return;
    if (autoLuPourTexteRef.current === texte) return;

    autoLuPourTexteRef.current = texte;
    demarrerLecture();
    if (onAutoLireDemarre) {
      onAutoLireDemarre();
    }
  }, [supporte, autoLire, texte, demarrerLecture, onAutoLireDemarre]);

  if (!supporte || !texte) {
    return null;
  }

  // État 1 : Inactif (bouton pour lancer l'écoute)
  if (etat === "idle") {
    return (
      <button
        onClick={demarrerLecture}
        type="button"
        title={t("audio.ecouter")}
        aria-label={t("audio.ecouter")}
        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-[18px] font-medium text-slate-600 dark:text-slate-300 hover:text-emerald-800 dark:hover:text-emerald-400 hover:bg-slate-200/60 dark:hover:bg-slate-800 transition-colors ${className}`}
      >
        <Volume2 className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
        <span>{label || t("chat.ecouter")}</span>
      </button>
    );
  }

  // État 2 & 3 : En cours de lecture ou en Pause
  return (
    <div
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border border-emerald-300 dark:border-emerald-800 bg-emerald-50/80 dark:bg-emerald-950/60 text-emerald-900 dark:text-emerald-200 text-[18px] shadow-sm ${className}`}
    >
      <span className="flex items-center gap-1 text-[18px] font-semibold pr-1">
        <span className="relative flex h-2 w-2">
          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
          <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-600"></span>
        </span>
        <span className="hidden sm:inline">
          {etat === "playing" ? t("chat.enLecture") : t("chat.pause")}
        </span>
      </span>

      {etat === "playing" ? (
        <button
          onClick={mettreEnPause}
          type="button"
          title={t("audio.pause")}
          className="p-1 rounded text-emerald-800 dark:text-emerald-300 hover:bg-emerald-200/60 dark:hover:bg-emerald-900/60 transition-colors"
        >
          <Pause className="w-4 h-4" />
        </button>
      ) : (
        <button
          onClick={reprendreLecture}
          type="button"
          title={t("audio.reprendre")}
          className="p-1 rounded text-emerald-800 dark:text-emerald-300 hover:bg-emerald-200/60 dark:hover:bg-emerald-900/60 transition-colors"
        >
          <Play className="w-4 h-4 fill-current" />
        </button>
      )}

      <button
        onClick={arreterLecture}
        type="button"
        title={t("audio.arreter")}
        className="p-1 rounded text-slate-500 hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors"
      >
        <Square className="w-4 h-4 fill-current" />
      </button>
    </div>
  );
}
