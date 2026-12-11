import { useEffect, useState } from "react";
import DOMPurify from "dompurify";
import styled from "styled-components";
import { PageContainer } from "../components/layout";
import http from "../services/http";

const Page = styled(PageContainer)`
  line-height: 1.7;
  /* Same spacing as the sections the pages had before they came from Uplink */
  h2 {
    margin-top: 28px;
  }
  h2:first-of-type {
    margin-top: 21px;
  }
`;

interface Legal {
  title: string;
  html: string;
}

/** A legal page from Uplink → Your business → Legal, by its slug. */
export default function LegalPage({ slug }: { slug: string }) {
  const [page, setPage] = useState<Legal | null>(null);

  useEffect(() => {
    let active = true;
    http
      .get<Legal>(`/api/site/legal/${slug}`)
      .then(({ data }) => active && setPage(data))
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [slug]);

  if (!page) return null;
  return (
    <Page>
      <h1>{page.title}</h1>
      <div dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(page.html, { ADD_ATTR: ["target"] }) }} />
    </Page>
  );
}
