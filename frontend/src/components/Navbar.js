"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import Logo from "./Logo";
import ThemeToggle from "./ThemeToggle";
import LanguageToggle from "./LanguageToggle";
import { useLanguage } from "./LanguageContext";
import { obtenirToken, obtenirProfil, estRoleAdmin } from "../lib/api";
import { BookOpen, Sparkles, User, Shield } from "lucide-react";

export default function Navbar() {
  const [connecte, setConnecte] = useState(false);
  const [estAdmin, setEstAdmin] = useState(false);
  const { t } = useLanguage();

  useEffect(() => {
    const token = obtenirToken();
    setConnecte(!!token);

    if (token) {
      if (estRoleAdmin()) {
        setEstAdmin(true);
      }
      obtenirProfil().then((p) => {
        if (p && p.role === "admin") {
          setEstAdmin(true);
        } else {
          setEstAdmin(false);
        }
      }).catch(() => {});
    }
  }, []);

  return (
    <header className="sticky top-0 z-40 w-full border-b border-slate-200 dark:border-slate-800 bg-white/90 dark:bg-slate-950/90 backdrop-blur-md transition-colors">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 min-h-16 py-2 flex flex-wrap items-center justify-between gap-3">
        {/* Logo & Navigation gauche */}
        <div className="flex items-center gap-6">
          <Logo size="md" />

          <nav className="hidden md:flex items-center gap-4 text-[18px] font-semibold">
            <Link
              href="/explorer"
              className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300 hover:text-emerald-800 dark:hover:text-emerald-400 transition-colors"
            >
              <BookOpen className="w-4 h-4" />
              <span>{t("nav.explorer")}</span>
            </Link>
            <Link
              href="/a-propos"
              className="text-slate-600 dark:text-slate-300 hover:text-emerald-800 dark:hover:text-emerald-400 transition-colors"
            >
              {t("nav.aPropos")}
            </Link>
            <a
              href="#thematiques"
              className="text-slate-600 dark:text-slate-300 hover:text-emerald-800 dark:hover:text-emerald-400 transition-colors"
            >
              {t("nav.domaines")}
            </a>
            <a
              href="#fonctionnalites"
              className="text-slate-600 dark:text-slate-300 hover:text-emerald-800 dark:hover:text-emerald-400 transition-colors"
            >
              {t("nav.fonctionnalites")}
            </a>
          </nav>
        </div>

        {/* Liens d'accès direct, Toggle Langue & Toggle thème */}
        <div className="flex flex-wrap items-center gap-2 sm:gap-2.5">
          <LanguageToggle />
          <ThemeToggle />

          {connecte ? (
            <>
              {estAdmin && (
                <Link
                  href="/admin"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-800 dark:text-amber-300 border border-amber-500/40 text-[22px] font-bold transition-all shadow-sm ring-1 ring-amber-500/20"
                  title="Tableau de bord Administrateur"
                >
                  <Shield className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                  <span>Espace Admin</span>
                </Link>
              )}
              <Link
                href="/profil"
                className="p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                title={t("nav.profil")}
              >
                <User className="w-5 h-5" />
              </Link>
              <Link
                href="/consultation"
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-800 hover:bg-emerald-700 text-white text-[22px] font-semibold transition-colors shadow-sm"
              >
                <Sparkles className="w-4 h-4" />
                <span>{t("nav.consultation")}</span>
              </Link>
            </>
          ) : (
            <>
              <Link
                href="/connexion"
                className="px-3 py-1.5 text-[18px] font-medium text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white transition-colors"
              >
                {t("nav.connexion")}
              </Link>
              <Link
                href="/inscription"
                className="px-3.5 py-1.5 rounded-lg bg-emerald-800 hover:bg-emerald-700 text-white text-[22px] font-medium transition-colors shadow-sm"
              >
                {t("nav.inscription")}
              </Link>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
