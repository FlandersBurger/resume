import { Link } from "react-router-dom";
import { useText } from "../services/site";

export default function NotFound() {
  const t = useText();
  return (
    <div style={{ textAlign: "center", marginTop: 60 }}>
      <h1>{t("notfound.heading")}</h1>
      <Link to="/home">{t("notfound.home")}</Link>
    </div>
  );
}
