import { useState } from "react";
import DOMPurify from "dompurify";
import styled from "styled-components";
import { SiteImg } from "../components/SiteImg";
import { Job, Skill, useResume, useText } from "../services/site";

const ExperiencePage = styled.div`
  padding-bottom: 100px;
  p.story {
    padding: 8px 0;
  }
  .list-group {
    padding: 8px 0;
  }
`;

const JobRow = styled.div`
  display: grid;
  grid-template-columns: 120px 1fr;
  grid-template-areas:
    "logo title"
    "logo body";
  gap: 0 16px;
  margin: 10px 0;

  @media (max-width: 767px) {
    grid-template-columns: 90px 1fr;
    grid-template-areas:
      "logo title"
      "body body";
  }
`;

const JobLogoArea = styled.div`
  grid-area: logo;
`;

const JobTitleArea = styled.div`
  grid-area: title;
`;

const JobBodyArea = styled.div`
  grid-area: body;
  margin-top: 10px;
  @media (max-width: 767px) {
    padding-left: 8px;
  }
`;

const JobImageBox = styled.div`
  box-shadow: 5px 5px 5px rgba(0, 0, 0, 0.25);
  border-radius: 7px;
  border: 1px solid var(--border);
  background-color: var(--surface);
  padding: 5px;
  margin-top: 10px;
  img {
    width: 100%;
    display: block;
  }
`;

const ProjectSkill = styled.div`
  float: left;
  cursor: pointer;
  max-width: 70px;
`;

const ProjectSkillImage = styled(SiteImg)`
  max-height: 30px;
  padding-right: 8px;
  padding-top: 4px;
  padding-bottom: 4px;
  &:hover {
    transform: scale(1.2);
  }
`;

function getTimeSpan(job: Job, today: string) {
  const start = new Date(job.startDate).getFullYear();
  const end = job.endDate ? new Date(job.endDate).getFullYear() : today;
  return `${start} - ${end}`;
}

function JobSection({ job, skills }: { job: Job; skills: Skill[] }) {
  const [tab, setTab] = useState<"story" | "projects" | "responsibilities">("story");
  const getSkill = (code: string) => skills.find((s) => s.code === code);
  const t = useText();

  return (
    <JobRow>
      <JobLogoArea>
        <JobImageBox>{job.logo && <SiteImg image={job.logo} sizes="120px" maxWidth={384} />}</JobImageBox>
      </JobLogoArea>
      <JobTitleArea>
        <h2>{job.company}</h2>
        <h4>
          {job.title} ~ {getTimeSpan(job, t("experience.today"))}
        </h4>
      </JobTitleArea>
      <JobBodyArea>
        {job.projects?.length || job.responsibilities?.length ? (
          <ul className="nav nav-pills">
            <li className={tab === "story" ? "active" : ""}>
              <a onClick={() => setTab("story")} style={{ cursor: "pointer" }}>
                {t("experience.tab_story")}
              </a>
            </li>
            {job.projects && job.projects.length > 0 && (
              <li className={tab === "projects" ? "active" : ""}>
                <a onClick={() => setTab("projects")} style={{ cursor: "pointer" }}>
                  {t("experience.tab_projects")}
                </a>
              </li>
            )}
            {job.responsibilities && job.responsibilities.length > 0 && (
              <li className={tab === "responsibilities" ? "active" : ""}>
                <a onClick={() => setTab("responsibilities")} style={{ cursor: "pointer" }}>
                  {t("experience.tab_responsibilities")}
                </a>
              </li>
            )}
          </ul>
        ) : null}

        {tab === "story" && <p className="story">{job.story}</p>}

        {tab === "projects" && job.projects && (
          <div>
            {job.projects.map((project, i) => (
              <div key={i}>
                <h4>{project.name}</h4>
                {project.url && (
                  <a href={project.url} target="_blank" rel="noreferrer">
                    {project.url}
                  </a>
                )}
                {project.description && (
                  <p dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(project.description) }} />
                )}
                {project.tldr && (
                  <p>
                    <strong title={t("common.tldr_title")}>{t("common.tldr")}</strong>{" "}
                    <span dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(project.tldr) }} />
                  </p>
                )}
                <div className="clearfix">
                  {[...(project.skills ?? [])].sort().map((skillCode) => {
                    const skill = getSkill(skillCode);
                    if (!skill?.logo) return null;
                    return (
                      <ProjectSkill key={skillCode} title={skill.name}>
                        <ProjectSkillImage image={skill.logo} sizes="70px" maxWidth={128} alt={skill.name} />
                      </ProjectSkill>
                    );
                  })}
                </div>
                {i < job.projects.length - 1 && <hr />}
              </div>
            ))}
          </div>
        )}

        {tab === "responsibilities" && job.responsibilities && (
          <ul className="list-group">
            {[...job.responsibilities]
              .sort((a, b) => a.name.localeCompare(b.name))
              .map((r) => (
                <li key={r.name} className="list-group-item">
                  <strong>{r.name}:</strong> {r.description}
                </li>
              ))}
          </ul>
        )}
      </JobBodyArea>
    </JobRow>
  );
}

export default function Experience() {
  const resume = useResume();
  const t = useText();
  const skills = resume?.skills.filter((s) => s.enabled) ?? [];

  return (
    <ExperiencePage>
      <h1>{t("experience.heading")}</h1>
      {resume?.jobs.map((job) => (
        <JobSection key={job.code} job={job} skills={skills} />
      ))}
    </ExperiencePage>
  );
}
