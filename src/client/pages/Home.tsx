import { Link } from "react-router-dom";
import styled from "styled-components";
import { Fragment } from "react";
import { PageContainer } from "../components/layout";
import { SiteImg } from "../components/SiteImg";
import { useSite, useText } from "../services/site";

const HomeHero = styled.div`
  display: flex;
  align-items: center;
  gap: 32px;
  margin-bottom: 36px;
  @media (max-width: 600px) {
    flex-direction: column;
    text-align: center;
  }
`;

const HomeAvatar = styled(SiteImg)`
  width: 160px;
  height: 160px;
  border-radius: 50%;
  object-fit: cover;
  object-position: center top;
  box-shadow: 0 4px 20px rgba(0, 0, 0, 0.35);
  flex-shrink: 0;
`;

const HomeHeroText = styled.div`
  h1 {
    margin: 0 0 4px;
    font-size: 2.4em;
  }
  h2 {
    margin: 0 0 8px;
    font-size: 1.3em;
    font-weight: 400;
    opacity: 0.75;
  }
`;

const HomeTagline = styled.p`
  margin: 0;
  font-size: 0.9em;
  color: var(--text-secondary);
`;

const HomeInfo = styled.div`
  display: flex;
  flex-direction: column;
  gap: 12px;
  margin-bottom: 36px;
`;

const HomeInfoItem = styled.div`
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 10px 16px;
  border-radius: 8px;
  background: rgba(128, 128, 128, 0.08);
  .fa,
  .fab {
    font-size: 1.1em;
    width: 20px;
    text-align: center;
    opacity: 0.7;
  }
  a {
    color: var(--accent-hover);
    text-decoration: underline;
  }
`;

const HomeSocial = styled.span`
  display: flex;
  gap: 8px;
  a {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 28px;
    min-height: 28px;
    text-decoration: none;
  }
  .fab {
    width: auto;
    opacity: 1;
  }
`;

const HomeNav = styled.div`
  display: flex;
  gap: 10px;
  flex-wrap: wrap;
`;

const HomeNavBtn = styled(Link)`
  flex: 1 1 0;
  text-align: center;
`;

const HomeLegal = styled.nav`
  margin-top: 24px;
  text-align: center;
  font-size: 0.8em;
  color: var(--text-muted);
  a {
    color: inherit;
  }
`;

export default function Home() {
  const { business, languages, nav, legal } = useSite();
  const t = useText();
  return (
    <PageContainer $maxWidth="700px">
      <HomeHero>
        {business.logomark && (
          <HomeAvatar image={business.logomark} sizes="160px" maxWidth={384} alt={business.name} fetchPriority="high" />
        )}
        <HomeHeroText>
          <h1>{business.name}</h1>
          <h2>{business.tagline}</h2>
          <HomeTagline>{t("home.tagline")}</HomeTagline>
        </HomeHeroText>
      </HomeHero>

      <HomeInfo>
        <HomeInfoItem>
          <i className="fa fa-certificate" />
          <span>{t("home.degree")}</span>
        </HomeInfoItem>
        <HomeInfoItem>
          <i className="fa fa-map-marker" />
          <span>{t("home.location")}</span>
        </HomeInfoItem>
        <HomeInfoItem>
          <i className="fa fa-language" />
          <span>
            {languages.map((language, i) => (
              <Fragment key={language.name}>
                {i > 0 && " · "}
                {language.link ? (
                  <a href={language.link} target="_blank" rel="noreferrer">
                    {language.name}
                  </a>
                ) : (
                  language.name
                )}
              </Fragment>
            ))}
          </span>
        </HomeInfoItem>
        <HomeInfoItem>
          <i className="fa fa-hashtag" />
          <HomeSocial>
            {business.social.map((link) => (
              <a key={link.href} href={link.href} target="_blank" rel="noreferrer" aria-label={link.label}>
                <i className={`fab fa-${link.platform} fa-lg`} />
              </a>
            ))}
          </HomeSocial>
        </HomeInfoItem>
      </HomeInfo>

      <HomeNav>
        {nav
          .filter((link) => link.group === "home")
          .map((link) => (
            <HomeNavBtn key={link.path} to={link.path} className="btn btn-default">
              {link.label}
            </HomeNavBtn>
          ))}
      </HomeNav>

      {legal.length > 0 && (
        <HomeLegal aria-label="Legal">
          {legal.map((link, i) => (
            <Fragment key={link.path}>
              {i > 0 && " · "}
              <Link to={link.path}>{link.label}</Link>
            </Fragment>
          ))}
        </HomeLegal>
      )}
    </PageContainer>
  );
}
