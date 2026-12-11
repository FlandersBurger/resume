import { useEffect, useRef, useState } from "react";
import DOMPurify from "dompurify";
import styled from "styled-components";
import { SiteImg } from "../components/SiteImg";
import { Skill, SiteImage, useResume, useText } from "../services/site";

const SkillsPage = styled.div`
  width: 100%;
  /* The skill list is painted in the secondary palette colour (#222) and lighter steps of it. */
  --skill-item: var(--c-secondary);
  --skill-item-hover: hsl(from var(--c-secondary) h s calc(l + 6.67));
  --skill-item-active: hsl(from var(--c-secondary) h s calc(l + 13.33));
`;

const SkillSelectorWrap = styled.div`
  position: relative;
`;

const SkillSelector = styled.div`
  column-gap: 0;
  margin-left: 0;
  line-height: 0;
  display: flex;
  flex-direction: column;
  height: calc(100vh - 120px);
  overflow-y: scroll;
  overflow-x: hidden;
  -ms-overflow-style: none;
  scrollbar-width: none;
  &::-webkit-scrollbar {
    display: none;
  }
`;

const SelectableSkill = styled.div<{ $highlighted?: boolean }>`
  width: 100%;
  padding: 0;
  border-radius: 8px;
  cursor: pointer;
  &:hover .skill-item-inner {
    background-color: var(--skill-item-hover);
  }
  ${({ $highlighted }) =>
    $highlighted &&
    `
    .skill-item-inner { background-color: var(--skill-item-active) !important; }
    .skill-percentage-bar { background-color: rgba(255,255,255,0.9); }
  `}
`;

const SkillItem = styled.div`
  display: flex;
  align-items: center;
  position: relative;
  background-color: var(--skill-item);
  border-radius: 8px;
  margin: 4px;
  width: calc(100% - 8px);
  padding-bottom: 4px;
  box-sizing: border-box;
  img {
    max-height: 42px;
    max-width: 42px;
    padding: 6px;
    flex-shrink: 0;
    filter: drop-shadow(0 0 3px rgba(255, 255, 255, 0.5));
  }
`;

const SkillLabel = styled.p`
  margin: 0;
  font-size: 0.85em;
  font-weight: 500;
  color: var(--c-on-secondary);
`;

const SkillPercentageBar = styled.div<{ $width: number }>`
  position: absolute;
  bottom: 0;
  left: 0;
  height: 3px;
  width: ${({ $width }) => $width}%;
  background-color: rgba(255, 255, 255, 0.5);
  border-radius: 0 0 8px 8px;
`;

function DoughnutChart({ percentage, image }: { percentage: number; image: SiteImage | null }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const size = 150;
    canvas.width = size;
    canvas.height = size;
    const cx = size / 2,
      cy = size / 2,
      r = 60,
      lineW = 15;
    const start = -Math.PI / 2;
    const end = start + (2 * Math.PI * percentage) / 100;
    // The ring's track and fill follow the theme: the border colour and the skill list's hover shade.
    const styles = getComputedStyle(canvas);
    const track = styles.getPropertyValue("--c-border").trim();
    const fill = styles.getPropertyValue("--skill-item-hover").trim();
    ctx.clearRect(0, 0, size, size);
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, 2 * Math.PI);
    ctx.strokeStyle = track;
    ctx.lineWidth = lineW;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, r, start, end);
    ctx.strokeStyle = fill;
    ctx.lineWidth = lineW;
    ctx.stroke();
  }, [percentage]);
  return (
    <div className="selected-skill" style={{ position: "relative", width: 150, height: 150, margin: "0 auto" }}>
      <canvas ref={canvasRef} />
      {image && (
        <SiteImg
          image={image}
          sizes="60px"
          maxWidth={128}
          alt=""
          style={{
            position: "absolute",
            top: "50%",
            left: "50%",
            transform: "translate(-50%, -50%)",
            maxWidth: 60,
            maxHeight: 60,
            pointerEvents: "none",
          }}
        />
      )}
    </div>
  );
}

export default function Skills() {
  const [categories, setCategories] = useState<Record<string, Skill[]>>({});
  const [selectedSkill, setSelectedSkill] = useState<Skill | null>(null);
  const resume = useResume();
  const t = useText();

  useEffect(() => {
    if (!resume) return;
    const enabled = resume.skills.filter((s) => s.enabled);
    const cats = enabled.reduce<Record<string, Skill[]>>((acc, skill) => {
      if (!acc[skill.category]) acc[skill.category] = [];
      acc[skill.category].push(skill);
      return acc;
    }, {});
    setCategories(cats);
    if (enabled.length) setSelectedSkill(enabled[0]);
  }, [resume]);

  const projects = resume?.jobs.flatMap((job) => job.projects) ?? [];
  const filteredProjects = selectedSkill ? projects.filter((p) => p.skills?.includes(selectedSkill.code)) : [];

  return (
    <SkillsPage>
      <h1>{t("skills.heading")}</h1>
      <SkillSelectorWrap className="col-xs-3" style={{ padding: 0 }}>
        <SkillSelector>
          {Object.entries(categories).map(([categoryName, categorySkills]) => (
            <div key={categoryName}>
              <h3 className="hidden-xs">{categoryName}</h3>
              {[...categorySkills]
                .sort((a, b) => b.percentage - a.percentage)
                .map((skill) => (
                  <SelectableSkill
                    key={skill.code}
                    $highlighted={selectedSkill?.code === skill.code}
                    onClick={() => setSelectedSkill(skill)}
                  >
                    <SkillItem className="skill-item-inner">
                      {skill.logo && <SiteImg image={skill.logo} sizes="42px" maxWidth={128} alt={skill.name} />}
                      <SkillLabel>{skill.name}</SkillLabel>
                      <SkillPercentageBar className="skill-percentage-bar" $width={skill.percentage} />
                    </SkillItem>
                  </SelectableSkill>
                ))}
            </div>
          ))}
        </SkillSelector>
      </SkillSelectorWrap>
      <div className="skill-display col-xs-9">
        {selectedSkill && (
          <>
            <DoughnutChart percentage={selectedSkill.percentage} image={selectedSkill.logo} />
            <div className="selected-skill-text">
              <h1>{selectedSkill.name}</h1>
              <p dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(selectedSkill.description) }} />
              {selectedSkill.tldr && (
                <p>
                  <strong title={t("common.tldr_title")}>{t("common.tldr")}</strong>{" "}
                  <span dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(selectedSkill.tldr) }} />
                </p>
              )}
              {filteredProjects.length > 0 && (
                <>
                  <h3>{t("skills.used_in")}</h3>
                  <ul>
                    {filteredProjects.map((p) => (
                      <li key={p.name}>{p.name}</li>
                    ))}
                  </ul>
                </>
              )}
            </div>
          </>
        )}
      </div>
    </SkillsPage>
  );
}
