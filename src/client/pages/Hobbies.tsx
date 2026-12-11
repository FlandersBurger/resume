import { useEffect, useState } from "react";
import styled from "styled-components";
import { useNavigate, useParams } from "react-router-dom";
import { SiteImg } from "../components/SiteImg";
import http from "../services/http";
import type { SiteImage } from "../services/site";
import { fadeInUp } from "../styles/animations";

const AnimatedButton = styled.button<{ $index: number }>`
  opacity: 0;
  animation: ${fadeInUp} 0.3s ease forwards;
  animation-delay: ${({ $index }) => $index * 60}ms;
`;

const ImageGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
  gap: 16px;
`;

const ImageCell = styled.div<{ $index: number }>`
  display: flex;
  flex-direction: column;
  opacity: 0;
  animation: ${fadeInUp} 0.3s ease forwards;
  animation-delay: ${({ $index }) => Math.min($index * 30, 480)}ms;
`;

const HobbyImage = styled(SiteImg)`
  width: 100%;
  border-radius: 4px;
  margin-bottom: 8px;
  transition:
    transform 0.2s ease,
    box-shadow 0.2s ease;

  &:hover {
    transform: scale(1.05);
    box-shadow: 0 4px 14px rgba(0, 0, 0, 0.18);
  }
`;

interface HobbyPhoto {
  name: string;
  link?: string;
  photo: SiteImage;
}

interface Hobby {
  name: string;
  icon: string;
  photos: HobbyPhoto[];
}

export default function Hobbies() {
  const [hobbies, setHobbies] = useState<Hobby[]>([]);
  const [selected, setSelected] = useState<Hobby | null>(null);
  const { hobby } = useParams<{ hobby: string }>();
  const navigate = useNavigate();

  useEffect(() => {
    http.get<Hobby[]>("/api/site/hobbies").then(({ data }) => {
      const shuffled = data.map((h) => ({
        ...h,
        photos: [...h.photos].sort(() => Math.random() - 0.5),
      }));
      setHobbies(shuffled);
      const match = shuffled.find((h) => h.name.toLowerCase() === hobby) ?? shuffled[0] ?? null;
      setSelected(match);
    });
  }, []);

  return (
    <>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 24, justifyContent: "center" }}>
        {hobbies.map((hobby, i) => (
          <AnimatedButton
            key={hobby.name}
            $index={i}
            onClick={() => {
              setSelected(hobby);
              navigate(`/hobbies/${hobby.name.toLowerCase()}`);
            }}
            className={`btn btn-lg ${selected?.name === hobby.name ? "btn-primary" : "btn-default"}`}
          >
            {hobby.icon && <i className={`fa ${hobby.icon}`} style={{ marginRight: 8 }} />}
            {hobby.name}
          </AnimatedButton>
        ))}
      </div>

      {selected && (
        <ImageGrid key={selected.name}>
          {selected.photos.map((image, i) => (
            <ImageCell key={i} $index={i}>
              <a href={image.link} target="_blank" rel="noreferrer" style={{ display: "block" }}>
                <HobbyImage
                  image={image.photo}
                  sizes="(max-width: 600px) 50vw, 200px"
                  maxWidth={640}
                  alt={image.name || image.photo.alt}
                  className="img-rounded"
                  style={{ aspectRatio: "1", objectFit: "cover" }}
                />
              </a>
              <p
                style={{
                  fontSize: "0.8em",
                  textAlign: "center",
                  marginTop: 4,
                  wordBreak: "break-word",
                  minHeight: "2.4em",
                }}
              >
                {image.name}
              </p>
            </ImageCell>
          ))}
        </ImageGrid>
      )}
    </>
  );
}
