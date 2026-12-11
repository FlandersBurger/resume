import { createContext, ReactNode, useContext, useEffect, useState } from "react";
import http from "./http";

// What the site shows comes from Uplink (src/controllers/uplinkSite.ts). The server puts the
// site-wide part in index.html (<script id="site-data">), so the first render already has it.

export interface SiteImage {
  src: string;
  width: number | null;
  height: number | null;
  alt: string;
  blur: string | null;
  fixed: boolean;
}

export interface SiteData {
  business: {
    name: string;
    tagline: string;
    logomark: SiteImage | null;
    email: { display: string; href: string } | null;
    phone: { display: string; href: string } | null;
    serviceArea: string;
    social: { platform: string; label: string; href: string }[];
  };
  text: Record<string, { text: string; link?: string }>;
  nav: { group: string; label: string; path: string }[];
  languages: { name: string; englishName: string; link?: string; level: string; printOrder: number }[];
  doodles: { section: string; label: string; description: string; icon: string; path: string }[];
  contactSubjects: { name: string; icon: string; text: string }[];
  hobbies: { name: string; icon: string }[];
  quizzes: { slug: string; title: string; description: string }[];
  /** The published legal pages, in Uplink's footer order. */
  legal: { label: string; path: string }[];
  credit: boolean;
}

export interface Project {
  name: string;
  url?: string;
  description?: string;
  tldr?: string;
  skills?: string[];
}

export interface Job {
  code: string;
  company: string;
  title: string;
  logo: SiteImage | null;
  story: string;
  startDate: string;
  endDate?: string;
  projects: Project[];
  responsibilities: { name: string; description: string }[];
}

export interface Skill {
  code: string;
  name: string;
  kind: string;
  category: string;
  enabled: boolean;
  onResume: boolean;
  percentage: number;
  description: string;
  tldr: string;
  logo: SiteImage | null;
}

export interface Resume {
  jobs: Job[];
  skills: Skill[];
}

export const EMPTY_SITE: SiteData = {
  business: { name: "", tagline: "", logomark: null, email: null, phone: null, serviceArea: "", social: [] },
  text: {},
  nav: [],
  languages: [],
  doodles: [],
  contactSubjects: [],
  hobbies: [],
  quizzes: [],
  legal: [],
  credit: false,
};

function readEmbedded(): SiteData | null {
  const element = typeof document !== "undefined" ? document.getElementById("site-data") : null;
  if (!element?.textContent) return null;
  try {
    return JSON.parse(element.textContent) as SiteData;
  } catch {
    return null;
  }
}

const SiteContext = createContext<SiteData>(EMPTY_SITE);

export function SiteProvider({ children, initial }: { children: ReactNode; initial?: SiteData }) {
  const [site, setSite] = useState<SiteData>(() => initial ?? readEmbedded() ?? EMPTY_SITE);

  useEffect(() => {
    if (initial || readEmbedded()) return;
    // Not served by the Express server (the Vite dev server): ask for it.
    http
      .get<SiteData>("/api/site")
      .then(({ data }) => setSite(data))
      .catch(() => {});
  }, [initial]);

  return <SiteContext.Provider value={site}>{children}</SiteContext.Provider>;
}

export const useSite = () => useContext(SiteContext);

/** Site text by key (Uplink → Site text); `{name}` placeholders are filled from `values`. */
export function useText() {
  const { text } = useSite();
  return (key: string, values?: Record<string, string | number>) => {
    let value = text[key]?.text ?? "";
    for (const [name, replacement] of Object.entries(values ?? {})) {
      value = value.split("{" + name + "}").join(String(replacement));
    }
    return value;
  };
}

let resumeRequest: Promise<Resume> | null = null;

/** Jobs and skills, fetched once per page load and shared by Experience, Skills and the printed résumé. */
export function useResume(): Resume | null {
  const [resume, setResume] = useState<Resume | null>(null);
  useEffect(() => {
    let active = true;
    resumeRequest ??= http.get<Resume>("/api/site/resume").then(({ data }) => data);
    resumeRequest
      .then((data) => active && setResume(data))
      .catch(() => {
        resumeRequest = null;
      });
    return () => {
      active = false;
    };
  }, []);
  return resume;
}

/** For tests: forget the shared résumé request. */
export const resetResumeCache = () => {
  resumeRequest = null;
};
