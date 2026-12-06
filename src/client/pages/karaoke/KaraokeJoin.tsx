import { FormEvent, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import styled from "styled-components";
import { Helmet } from "react-helmet-async";
import { CODE_LENGTH, normalizeRoomCode } from "@utils/karaoke";

const Page = styled.div`
  max-width: 420px;
  margin: 0 auto;
  padding: 20px 12px 60px;
`;

const CodeInput = styled.input`
  width: 100%;
  padding: 10px;
  font-family: monospace;
  font-size: 1.8em;
  letter-spacing: 0.25em;
  text-align: center;
  text-transform: uppercase;
  border: 1px solid var(--border);
  border-radius: 4px;
  background: var(--surface);
  color: var(--text);
`;

const Muted = styled.p`
  color: var(--text-muted);
  margin-top: 30px;
`;

/** Where the Doodles card leads: type the code from the TV, or go host a party. */
export default function KaraokeJoin() {
  const navigate = useNavigate();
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
      <form onSubmit={submit}>
        <p>Enter the code on the TV, or scan its QR code.</p>
        <CodeInput
          autoFocus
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
      </form>
      <Muted>
        Throwing the party? <Link to="/karaoke">Open the TV screen</Link> on whatever&apos;s showing on the TV, like a
        laptop tab cast to a Chromecast.
      </Muted>
    </Page>
  );
}
