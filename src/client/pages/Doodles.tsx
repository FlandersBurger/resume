import { Link } from "react-router-dom";
import styled from "styled-components";
import { Fragment } from "react";
import { useSite, useText } from "../services/site";
import { PageContainer, SectionLabel } from "../components/layout";
import { fadeInUp } from "../styles/animations";

const CardGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
  gap: 10px;
`;

const DoodleCard = styled(Link)<{ $index: number }>`
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  padding: 22px 12px 16px;
  border: 1px solid var(--border);
  border-radius: 6px;
  background: var(--surface);
  color: var(--text);
  text-decoration: none;
  opacity: 0;
  animation: ${fadeInUp} 0.3s ease forwards;
  animation-delay: ${({ $index }) => $index * 45}ms;
  transition:
    box-shadow 0.15s ease,
    transform 0.15s ease;

  &:hover {
    box-shadow: 0 3px 14px rgba(0, 0, 0, 0.1);
    transform: translateY(-2px);
    text-decoration: none;
    color: var(--text);
  }
`;

const CardIcon = styled.div`
  font-size: 2em;
  margin-bottom: 10px;
  color: var(--text-secondary);
`;

const CardTitle = styled.div`
  font-weight: 600;
  font-size: 0.92em;
`;

const CardDesc = styled.div`
  font-size: 0.75em;
  color: var(--text-muted);
  margin-top: 3px;
  line-height: 1.3;
`;

export default function Doodles() {
  const { doodles } = useSite();
  const t = useText();
  const sections = [
    { key: "playground", label: t("doodles.playground") },
    { key: "quizzes", label: t("doodles.quizzes") },
  ];
  let index = 0;

  return (
    <PageContainer $maxWidth="860px">
      {sections.map((section) => (
        <Fragment key={section.key}>
          <SectionLabel>{section.label}</SectionLabel>
          <CardGrid>
            {doodles
              .filter((item) => item.section === section.key)
              .map((item) => (
                <DoodleCard key={item.path} to={item.path} $index={index++}>
                  <CardIcon>
                    <i className={item.icon} />
                  </CardIcon>
                  <CardTitle>{item.label}</CardTitle>
                  <CardDesc>{item.description}</CardDesc>
                </DoodleCard>
              ))}
          </CardGrid>
        </Fragment>
      ))}
    </PageContainer>
  );
}
