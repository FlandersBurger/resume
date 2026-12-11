import { useEffect, useState } from "react";
import { SiteImg } from "../../components/SiteImg";
import type { SiteImage } from "../../services/site";
import { type ImageCredit, useQuiz } from "./QuizBase";

function ImageCreditLine({ credit }: { credit: ImageCredit }) {
  return (
    <small className="text-muted" style={{ display: "block", marginTop: 4 }}>
      Photo:{" "}
      <a href={credit.source} target="_blank" rel="noopener noreferrer">
        {credit.author}
      </a>
      ,{" "}
      {credit.licenseUrl ? (
        <a href={credit.licenseUrl} target="_blank" rel="noopener noreferrer">
          {credit.license}
        </a>
      ) : (
        credit.license
      )}
      , via Wikimedia Commons
    </small>
  );
}

function shuffle<T>(arr: T[]): T[] {
  return [...arr].sort(() => Math.random() - 0.5);
}

interface Animal {
  photo: SiteImage;
  credit: ImageCredit | null;
  name: string;
  answers: string[];
  guess: string | null;
}

export default function QuizSkeletons() {
  const quiz = useQuiz("skeletons");
  const [animals, setAnimals] = useState<Animal[]>([]);

  useEffect(() => {
    if (!quiz) return;
    const names = quiz.items.map((item) => item.answer);
    setAnimals(
      quiz.items.map((item) => {
        const others = shuffle(names.filter((n) => n !== item.answer)).slice(0, 5);
        return {
          photo: item.photo,
          credit: item.credit,
          name: item.answer,
          answers: shuffle([item.answer, ...others]),
          guess: null,
        };
      }),
    );
  }, [quiz]);

  const guess = (index: number, answer: string) => {
    setAnimals((prev) => prev.map((a, i) => (i === index ? { ...a, guess: answer } : a)));
  };

  const score = animals.filter((a) => a.guess === a.name).length;
  const answered = animals.filter((a) => a.guess !== null).length;

  return (
    <div className="quiz-page quiz-photos-page">
      <h1>{quiz?.title}</h1>
      {animals.map((animal, i) => {
        const panelClass = !animal.guess
          ? "panel-default"
          : animal.guess === animal.name
            ? "panel-success"
            : "panel-danger";
        return (
          <div key={i} className={`panel ${panelClass}`}>
            <div className="panel-heading">{i + 1}</div>
            <div className="panel-body">
              <SiteImg
                className="img-responsive img-rounded"
                image={animal.photo}
                sizes="(max-width: 768px) 100vw, 750px"
              />
              {animal.credit && <ImageCreditLine credit={animal.credit} />}
              <div className="input-group" style={{ marginTop: 8 }}>
                {animal.answers.map((answer) => {
                  let btnClass = "btn-default";
                  if (animal.guess) {
                    if (answer === animal.name) btnClass = "btn-success";
                    else if (answer === animal.guess) btnClass = "btn-danger";
                  }
                  return (
                    <button
                      key={answer}
                      className={`btn ${btnClass}`}
                      disabled={!!animal.guess}
                      onClick={() => guess(i, answer)}
                      style={{ marginRight: 4, marginBottom: 4 }}
                    >
                      {answer}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        );
      })}
      {answered === animals.length && animals.length > 0 && (
        <h1>
          {score} / {animals.length}
        </h1>
      )}
    </div>
  );
}
