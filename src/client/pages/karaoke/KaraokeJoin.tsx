import { FormEvent, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import styled from "styled-components";
import { Helmet } from "react-helmet-async";
import { CODE_LENGTH, normalizeRoomCode } from "@utils/karaoke";
import { useApp } from "../../context/AppContext";

const Page = styled.div`
  max-width: 720px;
  margin: 0 auto;
  padding: 20px 12px 60px;
`;

const Choices = styled.div`
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 16px;
  margin-top: 16px;

  @media (max-width: 600px) {
    grid-template-columns: 1fr;
  }
`;

const Choice = styled.section`
  display: flex;
  flex-direction: column;
  padding: 20px;
  border: 1px solid var(--border);
  border-radius: 4px;
  background: var(--surface);

  h3 {
    margin-top: 0;
  }
  p {
    color: var(--text-muted);
    flex: 1;
  }
  .fa {
    margin-right: 8px;
  }
`;

const CodeInput = styled.input`
  width: 100%;
  padding: 8px;
  font-family: monospace;
  font-size: 1.6em;
  letter-spacing: 0.25em;
  text-align: center;
  text-transform: uppercase;
  border: 1px solid var(--border);
  border-radius: 4px;
  background: var(--surface);
  color: var(--text);
`;

const Footer = styled.p`
  margin-top: 24px;
  text-align: center;
`;

/** Where the Doodles card leads: host a party on the TV, or join one with the code it shows. */
export default function KaraokeJoin() {
  const navigate = useNavigate();
  const { currentUser } = useApp();
  const [value, setValue] = useState("");
  const code = normalizeRoomCode(value);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (code) navigate(`/karaoke/${code}`);
  };

  return (
    <Page>
      <Helmet>
        <title>Karaoke</title>
      </Helmet>
      <h2>Karaoke</h2>
      <Choices>
        <Choice aria-labelledby="karaoke-host">
          <h3 id="karaoke-host">
            <i className="fa fa-tv" aria-hidden="true" />
            Host a party
          </h3>
          <p>
            Open the TV screen on whatever&apos;s showing on the TV, like a laptop tab cast to a Chromecast. Guests scan
            its QR code to add songs from their phones.
            {!currentUser && " You'll need to log in."}
          </p>
          <Link className="btn btn-primary btn-block" to="/karaoke">
            Open the TV screen
          </Link>
        </Choice>
        <Choice as="form" onSubmit={submit} aria-labelledby="karaoke-join">
          <h3 id="karaoke-join">
            <i className="fa fa-microphone" aria-hidden="true" />
            Join a party
          </h3>
          <p>Enter the code on the TV, or scan its QR code.</p>
          <CodeInput
            value={value}
            maxLength={CODE_LENGTH + 2}
            onChange={(e) => setValue(e.target.value)}
            aria-label="Party code"
            autoComplete="off"
            autoCapitalize="characters"
          />
          <button className="btn btn-primary btn-block" type="submit" disabled={!code} style={{ marginTop: 10 }}>
            Join the party
          </button>
        </Choice>
      </Choices>
      {currentUser?.owner && (
        <Footer>
          <Link to="/karaoke/songs">Vet the song catalog</Link>
        </Footer>
      )}
    </Page>
  );
}
