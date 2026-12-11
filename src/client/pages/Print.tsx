import { Job, Skill, useResume, useSite, useText } from "../services/site";
import styled from "styled-components";

const PrintContent = styled.div`
  /* The printed résumé keeps a classic serif of its own (not one of the site's theme fonts). */
  font-family: "Georgia", serif;
  font-size: 10pt;
  color: var(--print-text);
  line-height: 1.45;
`;

const PrHeader = styled.div`
  display: flex;
  justify-content: space-between;
  align-items: flex-end;
  border-bottom: 2.5pt solid var(--print-accent);
  padding-bottom: 8pt;
  margin-bottom: 10pt;
`;

const PrName = styled.h1`
  font-size: 22pt;
  font-weight: 700;
  margin: 0 0 2pt;
  color: var(--print-name);
`;

const PrTitle = styled.h2`
  font-size: 12pt;
  font-weight: 400;
  margin: 0;
  color: var(--print-accent);
`;

const PrHeaderRight = styled.div`
  text-align: right;
  font-size: 8.5pt;
  color: var(--print-contact);
  line-height: 1.6;
`;

const PrSectionTitle = styled.div`
  font-size: 11pt;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.08em;
  color: var(--print-accent);
  border-bottom: 1pt solid var(--print-accent);
  margin: 10pt 0 5pt;
  padding-bottom: 2pt;
`;

const PrSummary = styled.p`
  margin: 0 0 4pt;
  font-size: 9.5pt;
`;

const PrSkillsGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 6pt 14pt;
`;

const PrSkillCategoryName = styled.div`
  font-size: 7.5pt;
  font-weight: 700;
  text-transform: uppercase;
  color: var(--print-label);
  letter-spacing: 0.06em;
  margin-bottom: 3pt;
`;

const PrSkillRow = styled.div`
  display: flex;
  align-items: center;
  gap: 4pt;
  margin-bottom: 2.5pt;
`;

const PrSkillName = styled.span`
  flex: 0 0 90pt;
  font-size: 8.5pt;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
`;

const PrSkillBarBg = styled.div`
  flex: 1;
  height: 5pt;
  background: var(--print-bar-track);
  border-radius: 3pt;
  overflow: hidden;
`;

const PrSkillBarFill = styled.div<{ $width: number }>`
  height: 100%;
  width: ${({ $width }) => $width}%;
  background: var(--print-accent);
  border-radius: 3pt;
  print-color-adjust: exact;
  -webkit-print-color-adjust: exact;
`;

const PrJob = styled.div`
  margin-bottom: 8pt;
  page-break-inside: avoid;
`;

const PrJobHeader = styled.div`
  display: flex;
  align-items: baseline;
  gap: 6pt;
  margin-bottom: 2pt;
`;

const PrJobCompany = styled.span`
  font-weight: 700;
  font-size: 10pt;
`;

const PrJobTitle = styled.span`
  font-size: 9.5pt;
  color: var(--print-accent);
`;

const PrJobDates = styled.span`
  margin-left: auto;
  font-size: 8.5pt;
  color: var(--print-meta);
`;

const PrJobStory = styled.p`
  margin: 0 0 3pt;
  font-size: 9pt;
`;

const PrJobResponsibilities = styled.ul`
  margin: 0;
  padding-left: 14pt;
  font-size: 8.5pt;
  li {
    margin-bottom: 1.5pt;
  }
`;

const PrLangs = styled.div`
  display: flex;
  gap: 12pt;
  flex-wrap: wrap;
`;

const PrLangItem = styled.div`
  display: flex;
  flex-direction: column;
`;

const PrLangName = styled.span`
  font-weight: 700;
  font-size: 9pt;
`;

const PrLangLevel = styled.span`
  font-size: 8pt;
  color: var(--print-meta);
`;

function getTimeSpan(job: Job, present: string) {
  const start = new Date(job.startDate).getFullYear();
  const end = job.endDate ? new Date(job.endDate).getFullYear() : present;
  return `${start} – ${end}`;
}

export default function Print() {
  const resume = useResume();
  const { business, languages } = useSite();
  const t = useText();
  const skills = resume?.skills ?? [];
  const jobs = resume?.jobs ?? [];
  // Uplink → Site text "print.category_order": the order of the skill categories, comma-separated.
  const categoryOrder = t("print.category_order")
    .split(",")
    .map((category) => category.trim());

  const enabledSkills = skills
    .filter((s) => s.kind === "skill" && s.onResume)
    .sort(
      (a, b) => categoryOrder.indexOf(a.category) - categoryOrder.indexOf(b.category) || b.percentage - a.percentage,
    );

  const skillsByCategory = enabledSkills.reduce(
    (acc, s) => {
      if (!acc[s.category]) acc[s.category] = [];
      acc[s.category].push(s);
      return acc;
    },
    {} as Record<string, Skill[]>,
  );

  return (
    <PrintContent id="print-content">
      {/* ── Header ── */}
      <PrHeader>
        <div>
          <PrName>{business.name}</PrName>
          <PrTitle>{business.tagline}</PrTitle>
        </div>
        <PrHeaderRight>
          {business.email && <div>{business.email.display}</div>}
          {business.phone && <div>{business.phone.display}</div>}
          <div>{t("print.location")}</div>
          <div>{t("print.website")}</div>
          <div>{t("print.linkedin")}</div>
        </PrHeaderRight>
      </PrHeader>

      {/* ── Summary ── */}
      <PrSectionTitle>{t("print.summary_heading")}</PrSectionTitle>
      <PrSummary>{t("print.summary")}</PrSummary>

      {/* ── Skills ── */}
      <PrSectionTitle>{t("print.skills_heading")}</PrSectionTitle>
      <PrSkillsGrid>
        {Object.entries(skillsByCategory).map(([category, catSkills]) => (
          <div key={category}>
            <PrSkillCategoryName>{category}</PrSkillCategoryName>
            {catSkills.map((skill) => (
              <PrSkillRow key={skill.name}>
                <PrSkillName>{skill.name}</PrSkillName>
                <PrSkillBarBg>
                  <PrSkillBarFill $width={skill.percentage} />
                </PrSkillBarBg>
              </PrSkillRow>
            ))}
          </div>
        ))}
      </PrSkillsGrid>

      {/* ── Experience ── */}
      <PrSectionTitle>{t("print.experience_heading")}</PrSectionTitle>
      {jobs.map((job) => (
        <PrJob key={job.code}>
          <PrJobHeader>
            <PrJobCompany>{job.company}</PrJobCompany>
            <PrJobTitle>{job.title}</PrJobTitle>
            <PrJobDates>{getTimeSpan(job, t("print.present"))}</PrJobDates>
          </PrJobHeader>
          <PrJobStory>{job.story}</PrJobStory>
          {job.responsibilities.length > 0 && (
            <PrJobResponsibilities>
              {[...job.responsibilities]
                .sort((a, b) => a.name.localeCompare(b.name))
                .map((r) => (
                  <li key={r.name}>
                    <strong>{r.name}:</strong> {r.description}
                  </li>
                ))}
            </PrJobResponsibilities>
          )}
        </PrJob>
      ))}

      {/* ── Languages ── */}
      <PrSectionTitle>{t("print.languages_heading")}</PrSectionTitle>
      <PrLangs>
        {[...languages]
          .sort((a, b) => a.printOrder - b.printOrder)
          .map((language) => (
            <PrLangItem key={language.englishName}>
              <PrLangName>{language.englishName}</PrLangName>
              <PrLangLevel>{language.level}</PrLangLevel>
            </PrLangItem>
          ))}
      </PrLangs>
    </PrintContent>
  );
}
