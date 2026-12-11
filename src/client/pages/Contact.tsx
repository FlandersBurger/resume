import { useState } from "react";
import styled from "styled-components";
import { sendEmail } from "../services/email";
import { useApp } from "../context/AppContext";
import { useSite, useText } from "../services/site";
import { PageContainer } from "../components/layout";

const FieldRow = styled.div`
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
  @media (max-width: 480px) {
    grid-template-columns: 1fr;
  }
`;

const Field = styled.div`
  margin-bottom: 14px;
  label {
    display: block;
    font-size: 0.78em;
    font-weight: 600;
    color: var(--text-muted);
    text-transform: uppercase;
    letter-spacing: 0.06em;
    margin-bottom: 5px;
  }
`;

const SubjectGrid = styled.div`
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
  margin-bottom: 14px;
  @media (max-width: 400px) {
    grid-template-columns: 1fr;
  }
`;

const SubjectCard = styled.button<{ $active: boolean }>`
  text-align: left;
  padding: 11px 13px;
  border: 1px solid ${(p) => (p.$active ? "var(--accent)" : "var(--border)")};
  border-radius: 6px;
  background: ${(p) => (p.$active ? "var(--accent-soft)" : "var(--surface)")};
  cursor: pointer;
  width: 100%;
  transition:
    border-color 0.15s ease,
    background 0.15s ease;
  &:hover {
    border-color: var(--accent);
  }
`;

const SubjectLabel = styled.div`
  display: flex;
  align-items: center;
  gap: 6px;
  font-weight: 600;
  font-size: 0.87em;
  margin-bottom: 4px;
  color: var(--text);
`;

const SubjectDesc = styled.div`
  font-size: 0.76em;
  color: var(--text-muted);
  line-height: 1.35;
`;

const SuccessBox = styled.div`
  text-align: center;
  padding: 56px 0;
  i {
    display: block;
    font-size: 3em;
    color: var(--success);
    margin-bottom: 16px;
  }
  h4 {
    margin: 0 0 10px;
    font-size: 1.2em;
  }
  p {
    color: var(--text-muted);
    margin: 0;
    font-size: 0.9em;
  }
`;

export default function Contact() {
  const { toast } = useApp();
  const { contactSubjects } = useSite();
  const t = useText();
  const [sent, setSent] = useState(false);
  const [sending, setSending] = useState(false);
  const [contact, setContact] = useState({ email: "", name: "", phone: "", about: "", message: "" });
  const about = contact.about || contactSubjects[0]?.name || "";

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    setSending(true);
    try {
      await sendEmail({ ...contact, about });
      toast(t("contact.toast_sent"));
      setSent(true);
    } catch {
      toast(t("contact.toast_failed"));
      setSending(false);
    }
  };

  return (
    <PageContainer $maxWidth="540px">
      {sent ? (
        <SuccessBox>
          <i className="fa fa-check-circle" />
          <h4>{t("contact.sent_title")}</h4>
          <p>{t("contact.sent_text")}</p>
        </SuccessBox>
      ) : (
        <form onSubmit={handleSend}>
          <FieldRow>
            <Field>
              <label>{t("contact.name")}</label>
              <input
                className="form-control"
                type="text"
                value={contact.name}
                onChange={(e) => setContact({ ...contact, name: e.target.value })}
              />
            </Field>
            <Field>
              <label>{t("contact.email")}</label>
              <input
                className="form-control"
                type="email"
                value={contact.email}
                onChange={(e) => setContact({ ...contact, email: e.target.value })}
              />
            </Field>
          </FieldRow>

          <Field>
            <label>{t("contact.phone")}</label>
            <input
              className="form-control"
              type="tel"
              value={contact.phone}
              onChange={(e) => setContact({ ...contact, phone: e.target.value })}
            />
          </Field>

          <Field>
            <label>{t("contact.subject")}</label>
            <SubjectGrid>
              {contactSubjects.map((option) => (
                <SubjectCard
                  key={option.name}
                  type="button"
                  $active={about === option.name}
                  onClick={() => setContact({ ...contact, about: option.name })}
                >
                  <SubjectLabel>
                    <i className={option.icon} />
                    {option.name}
                  </SubjectLabel>
                  <SubjectDesc>{option.text}</SubjectDesc>
                </SubjectCard>
              ))}
            </SubjectGrid>
          </Field>

          <Field>
            <label htmlFor="message">{t("contact.message")}</label>
            <textarea
              id="message"
              className="form-control"
              rows={5}
              value={contact.message}
              onChange={(e) => setContact({ ...contact, message: e.target.value })}
            />
          </Field>

          <button type="submit" className="btn btn-default btn-block btn-lg" disabled={sending}>
            <i className={`fa ${sending ? "fa-spinner fa-spin" : "fa-paper-plane"}`} />{" "}
            {sending ? t("contact.sending") : t("contact.send")}
          </button>
        </form>
      )}
    </PageContainer>
  );
}
