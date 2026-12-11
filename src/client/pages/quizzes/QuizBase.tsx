import { useEffect, useRef, useState } from "react";
import styled from "styled-components";
import { fuzzyMatch } from "../../services/games";
import { SiteImg } from "../../components/SiteImg";
import http from "../../services/http";
import type { SiteImage } from "../../services/site";

const QuizPage = styled.div`
  margin: 5px auto;
  padding-bottom: 50px;
`;

const QuizPhotoPanel = styled.div`
  display: inline-flex;
  flex-direction: column;
  text-align: center;
  vertical-align: top;
  margin: 4px;
  width: 320px;
  .panel-body {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: flex-start;
    img {
      width: 300px;
      height: 200px;
      object-fit: contain;
      object-position: center;
      background: var(--surface-alt);
    }
  }
`;

export interface ImageCredit {
  author: string;
  license: string;
  licenseUrl?: string;
  source: string;
}

export interface QuizItem {
  answer: string;
  aliases: string[];
  photo: SiteImage;
  credit: ImageCredit | null;
}

export interface Quiz {
  slug: string;
  title: string;
  description: string;
  items: QuizItem[];
}

/** One quiz from Uplink → Quizzes and Quiz pictures, its pictures shuffled. */
export function useQuiz(slug: string): Quiz | null {
  const [quiz, setQuiz] = useState<Quiz | null>(null);
  useEffect(() => {
    let active = true;
    http
      .get<Quiz>(`/api/site/quiz/${slug}`)
      // A new order on every visit, as before.
      .then(({ data }) => active && setQuiz({ ...data, items: [...data.items].sort(() => Math.random() - 0.5) }))
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [slug]);
  return quiz;
}

type GuessState = "unanswered" | "correct" | "wrong";

interface FuzzyItem {
  photo: SiteImage;
  label: string;
  inputValue: string;
  state: GuessState;
  matchedLabel: string | null;
}

export function FuzzyImageQuiz({ name }: { name: string }) {
  const quiz = useQuiz(name);
  const [items, setItems] = useState<FuzzyItem[]>([]);
  const [fuzzyValues, setFuzzyValues] = useState<string[]>([]);
  const [aliasToLabel, setAliasToLabel] = useState<Record<string, string>>({});
  const inputRefs = useRef<(HTMLInputElement | null)[]>([]);

  useEffect(() => {
    if (!quiz) return;
    const labels = quiz.items.map((item) => item.answer);

    // Reverse map: alias string → canonical label
    const reverseMap: Record<string, string> = {};
    for (const item of quiz.items) {
      for (const alt of item.aliases) reverseMap[alt] = item.answer;
    }
    setAliasToLabel(reverseMap);

    // All values passed to fuzzy: canonical labels + all aliases
    setFuzzyValues([...labels, ...Object.keys(reverseMap)]);

    setItems(
      quiz.items.map((item) => ({
        photo: item.photo,
        label: item.answer,
        inputValue: "",
        state: "unanswered",
        matchedLabel: null,
      })),
    );
  }, [quiz]);

  const handleGuess = async (index: number) => {
    const item = items[index];
    if (item.state !== "unanswered" || !item.inputValue.trim()) return;
    const result = await fuzzyMatch(fuzzyValues, item.inputValue.trim());
    const rawMatch: string | null = result?.value ?? null;
    // Resolve alias → canonical label if needed
    const matched = rawMatch !== null ? (aliasToLabel[rawMatch] ?? rawMatch) : null;
    const correct = matched === item.label;
    setItems((prev) =>
      prev.map((it, i) => (i === index ? { ...it, state: correct ? "correct" : "wrong", matchedLabel: matched } : it)),
    );
  };

  const handleKeyDown = (e: React.KeyboardEvent, index: number) => {
    if (e.key === "Enter") handleGuess(index);
  };

  const answered = items.filter((it) => it.state !== "unanswered").length;
  const score = items.filter((it) => it.state === "correct").length;

  return (
    <QuizPage className="quiz-photos-page">
      <h1>{quiz?.title}</h1>
      {items.map((item, i) => {
        const panelClass =
          item.state === "correct" ? "panel-success" : item.state === "wrong" ? "panel-danger" : "panel-default";
        return (
          <QuizPhotoPanel key={i} className={`panel ${panelClass}`}>
            <div className="panel-heading">{i + 1}</div>
            <div className="panel-body">
              <SiteImg
                image={item.photo}
                sizes="300px"
                maxWidth={640}
                className="img-responsive img-rounded"
                alt=""
                style={{ marginBottom: 10 }}
              />
              <div className="input-group">
                <input
                  ref={(el) => {
                    inputRefs.current[i] = el;
                  }}
                  type="text"
                  className="form-control"
                  placeholder="Your guess…"
                  value={item.inputValue}
                  disabled={item.state !== "unanswered"}
                  onChange={(e) =>
                    setItems((prev) => prev.map((it, idx) => (idx === i ? { ...it, inputValue: e.target.value } : it)))
                  }
                  onKeyDown={(e) => handleKeyDown(e, i)}
                />
                <span className="input-group-btn">
                  <button
                    className={`btn ${item.state === "correct" ? "btn-success" : item.state === "wrong" ? "btn-danger" : "btn-default"}`}
                    disabled={item.state !== "unanswered"}
                    onClick={() => handleGuess(i)}
                  >
                    <i
                      className={`fas ${item.state === "correct" ? "fa-check" : item.state === "wrong" ? "fa-times" : "fa-paper-plane"}`}
                    />
                  </button>
                </span>
              </div>
              {item.state === "correct" && (
                <p className="text-success" style={{ marginTop: 6, marginBottom: 0 }}>
                  <strong>{item.label}</strong>
                </p>
              )}
              {item.state === "wrong" && (
                <p className="text-danger" style={{ marginTop: 6, marginBottom: 0 }}>
                  {item.matchedLabel ? (
                    <>
                      Closest match: <strong>{item.matchedLabel}</strong> — correct answer:{" "}
                      <strong>{item.label}</strong>
                    </>
                  ) : (
                    <>
                      Correct answer: <strong>{item.label}</strong>
                    </>
                  )}
                </p>
              )}
            </div>
          </QuizPhotoPanel>
        );
      })}
      {answered === items.length && items.length > 0 && (
        <h1>
          {score} / {items.length}
        </h1>
      )}
    </QuizPage>
  );
}
