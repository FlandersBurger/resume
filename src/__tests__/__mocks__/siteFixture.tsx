import { ReactNode } from "react";
import { EMPTY_SITE, SiteData, SiteProvider } from "../../client/services/site";

/** A small copy of the site data Uplink serves (Site text, Navigation, Contact subjects), for page tests. */
const text = (entries: Record<string, string>) =>
  Object.fromEntries(Object.entries(entries).map(([key, value]) => [key, { text: value }]));

export const siteFixture: SiteData = {
  ...EMPTY_SITE,
  business: { ...EMPTY_SITE.business, name: "Laurent Debacker" },
  text: text({
    "nav.brand": "Resume",
    "nav.login": "Login",
    "nav.logout": "Logout",
    "nav.profile": "Profile",
    "nav.print": "Print",
    "nav.privacy": "Privacy Policy",
    "nav.terms": "Terms of Service",
    "nav.dark_mode": "Dark mode",
    "nav.light_mode": "Light mode",
    "nav.switch_dark": "Switch to dark mode",
    "nav.switch_light": "Switch to light mode",
    "nav.toggle": "Toggle navigation",
    "nav.chat": "Chat",
    "nav.chat_unread": "Chat ({count} unread)",
    "nav.admin_mode": "Admin mode",
    "nav.on": "on",
    "nav.off": "off",
    "notfound.heading": "404 - Page Not Found",
    "notfound.home": "Go Home",
    "contact.name": "Name",
    "contact.email": "Email",
    "contact.phone": "Phone",
    "contact.subject": "Subject",
    "contact.message": "Message",
    "contact.send": "Send",
    "contact.sending": "Sending…",
    "contact.toast_sent": "Message sent",
    "contact.toast_failed": "Message send failed",
    "contact.sent_title": "Message sent",
    "contact.sent_text":
      "Thanks for dropping a line — I usually read my emails the same day unless I happen to be on holiday :)",
  }),
  nav: [
    { group: "navbar", label: "Experience", path: "/experience" },
    { group: "navbar", label: "Skills", path: "/skills" },
    { group: "navbar", label: "Contact", path: "/contact" },
    { group: "navbar", label: "Doodles", path: "/doodles" },
    { group: "navbar", label: "Ten Things", path: "/tenthings" },
  ],
  contactSubjects: [
    { name: "Spam", icon: "fa fa-bug", text: "I am a spam bot and automatically check the first option I find!" },
    {
      name: "Opportunity",
      icon: "fa fa-briefcase",
      text: "You seem to have the skills I seek, I'd like to talk about some opportunities.",
    },
    { name: "Resume", icon: "fa fa-file-alt", text: "I dig the resume, how did you make it?" },
    { name: "Other", icon: "fa fa-question-circle", text: "Sumtin else!" },
  ],
};

export const WithSite = ({ children }: { children: ReactNode }) => (
  <SiteProvider initial={siteFixture}>{children}</SiteProvider>
);
