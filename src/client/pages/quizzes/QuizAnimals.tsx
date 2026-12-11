import { useEffect, useState } from "react";
import { useSite } from "../../services/site";
import { getQuizFiles } from "../../services/quizzes";

function shuffle<T>(arr: T[]): T[] {
  return [...arr].sort(() => Math.random() - 0.5);
}

function toName(filename: string) {
  return filename.replace(/\.[^.]+$/, "").replace(/_/g, " ");
}

export default function QuizAnimals() {
  // The sounds stay in the repository (sounds/animals): Uplink holds images, not audio.
  const title = useSite().quizzes.find((quiz) => quiz.slug === "animals")?.title;
  const [animals, setAnimals] = useState<{ sound: string; name: string; answers: string[]; guess: string | null }[]>(
    [],
  );

  useEffect(() => {
    getQuizFiles("animals").then((files) => {
      const names = files.map(toName);
      setAnimals(
        files.map((sound) => {
          const name = toName(sound);
          const others = shuffle(names.filter((n) => n !== name)).slice(0, 5);
          return { sound, name, answers: shuffle([name, ...others]), guess: null };
        }),
      );
    });
  }, []);

  const guess = (index: number, answer: string) => {
    setAnimals((prev) => prev.map((a, i) => (i === index ? { ...a, guess: answer } : a)));
  };

  const score = animals.filter((a) => a.guess === a.name).length;
  const answered = animals.filter((a) => a.guess !== null).length;

  return (
    <div className="quiz-page">
      <h1>{title}</h1>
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
              <audio controls>
                <source src={`/animals/${animal.sound}`} type="audio/wav" />
                Your browser does not support the audio element.
              </audio>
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
