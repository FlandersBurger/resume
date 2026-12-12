import { Routes, Route, Navigate } from "react-router-dom";
import { createGlobalStyle } from "styled-components";
import { AppProvider } from "./context/AppContext";
import { Navbar } from "./components/Navbar";
import { ToastContainer } from "./components/ToastContainer";
import { ChatDrawer } from "./components/ChatDrawer";
import { RequireAdmin, RequireUser } from "./components/RequireUser";
import Print from "./pages/Print";
// The landing page is bundled eagerly so its hero image is discovered without a second round trip
import Home from "./pages/Home";
import { lazy, Suspense } from "react";
import { useApp } from "./context/AppContext";
import { SiteProvider } from "./services/site";
import { UplinkPageSeo, UplinkPoweredBy, UplinkThemePreview } from "./components/Uplink";

const LoginModal = lazy(() => import("./components/LoginModal"));

const NotFound = lazy(() => import("./pages/NotFound"));
const Experience = lazy(() => import("./pages/Experience"));
const Skills = lazy(() => import("./pages/Skills"));
const Hobbies = lazy(() => import("./pages/Hobbies"));
const Doodles = lazy(() => import("./pages/Doodles"));
const Contact = lazy(() => import("./pages/Contact"));
const Posts = lazy(() => import("./pages/Posts"));
const Profile = lazy(() => import("./pages/Profile"));
const Workout = lazy(() => import("./pages/Workout"));
const Charades = lazy(() => import("./pages/Charades"));
const Bubbles = lazy(() => import("./pages/Bubbles"));
const Asteroids = lazy(() => import("./pages/Asteroids"));
const Lemmings = lazy(() => import("./pages/Lemmings"));
const Minesweeper = lazy(() => import("./pages/Minesweeper"));
const Yahtzee = lazy(() => import("./pages/Yahtzee"));
const Stew = lazy(() => import("./pages/Stew"));
const Lists = lazy(() => import("./pages/Lists"));
const CareTracker = lazy(() => import("./pages/CareTracker"));
const KaraokeHost = lazy(() => import("./pages/karaoke/KaraokeHost"));
const KaraokeGuest = lazy(() => import("./pages/karaoke/KaraokeGuest"));
const KaraokeJoin = lazy(() => import("./pages/karaoke/KaraokeJoin"));
const KaraokeSongs = lazy(() => import("./pages/karaoke/KaraokeSongs"));
const Policy = lazy(() => import("./pages/Policy"));
const Terms = lazy(() => import("./pages/Terms"));
const TenThingsLayout = lazy(() => import("./pages/tenthings/TenThingsLayout"));
const TenThingsHome = lazy(() => import("./pages/tenthings/TenThingsHome"));
const TenThingsLists = lazy(() => import("./pages/tenthings/TenThingsLists"));
const TenThingsGame = lazy(() => import("./pages/TenThingsGame"));
const TenThingsPlay = lazy(() => import("./pages/TenThingsPlay"));
const TenThingsAdmin = lazy(() => import("./pages/TenThingsAdmin"));
const TenThingsSass = lazy(() => import("./pages/TenThingsSass"));
const TenThingsReview = lazy(() => import("./pages/TenThingsReview"));
const TenThingsMinigames = lazy(() => import("./pages/TenThingsMinigames"));
const TenThingsStats = lazy(() => import("./pages/TenThingsStats"));
const QuizGoogle = lazy(() => import("./pages/quizzes/QuizGoogle"));
const QuizLogos = lazy(() => import("./pages/quizzes/QuizLogos"));
const QuizAnimals = lazy(() => import("./pages/quizzes/QuizAnimals"));
const QuizFlags = lazy(() => import("./pages/quizzes/QuizFlags"));
const QuizMovies = lazy(() => import("./pages/quizzes/QuizMovies"));
const QuizSkeletons = lazy(() => import("./pages/quizzes/QuizSkeletons"));

const GlobalStyle = createGlobalStyle`
  body {
    min-width: 300px;
    overflow-x: hidden;
    background-color: var(--bg);
    color: var(--text);
  }
  [data-theme="dark"] {
    .navbar-default {
      background-color: var(--surface);
      border-color: var(--border);
    }
    .navbar-default .navbar-brand,
    .navbar-default .navbar-nav > li > a {
      color: var(--text);
    }
    .navbar-default .navbar-nav > li > a:hover,
    .navbar-default .navbar-nav > li > a:focus {
      color: var(--link);
      background-color: transparent;
    }
    .navbar-default .navbar-toggle .icon-bar {
      background-color: var(--text-muted);
    }
    .dropdown-menu {
      background-color: var(--surface);
      border-color: var(--border);
    }
    .dropdown-menu > li > a {
      color: var(--text);
    }
    .dropdown-menu > li > a:hover,
    .dropdown-menu > li > a:focus {
      background-color: var(--bg);
      color: var(--link);
    }
    .panel,
    .panel-default,
    .well,
    .modal-content {
      background-color: var(--surface);
      border-color: var(--border);
      color: var(--text);
    }
    .panel-default > .panel-heading {
      background-color: var(--bg);
      border-color: var(--border);
      color: var(--text);
    }
    .table {
      color: var(--text);
    }
    .table > thead > tr > th,
    .table > tbody > tr > td,
    .table > tbody > tr > th {
      border-color: var(--border);
    }
    .table-striped > tbody > tr:nth-of-type(odd) {
      background-color: var(--surface-alt);
    }
    .table-hover > tbody > tr:hover {
      background-color: var(--border);
    }
    .form-control,
    input,
    textarea,
    select {
      background-color: var(--surface);
      border-color: var(--border);
      color: var(--text);
    }
    .form-control::placeholder {
      color: var(--text-muted);
    }
    a {
      color: var(--link);
    }
    a.btn-primary,
    a.btn-primary:hover,
    a.btn-primary:focus {
      color: var(--c-on-primary);
    }
    hr {
      border-color: var(--border);
    }
    code,
    pre {
      background-color: var(--surface);
      color: var(--text);
    }
    .list-group-item {
      background-color: var(--surface);
      border-color: var(--border);
      color: var(--text);
    }
    .btn-default {
      background-color: var(--surface);
      border-color: var(--border);
      color: var(--text);
    }
  }
  .navbar {
    z-index: 100000;
  }
  .container {
    width: 100%;
  }
  .container .page,
  .page {
    margin-top: 55px;
  }
  .loading {
    position: fixed;
    left: 50%;
    top: 50%;
  }
  hr {
    clear: both;
  }
  .modal {
    top: 50px;
  }
  .print {
    display: none;
  }
  @media (max-width: 768px) {
    #footer {
      display: none;
    }
  }
  @media screen {
    #print-content {
      display: none;
    }
  }
  @media print {
    .navbar,
    .container.page,
    #toast {
      display: none !important;
    }
    #print-content {
      display: block !important;
    }
    @page {
      margin: 14mm 12mm;
    }
    thead,
    tfoot {
      display: none !important;
    }
    header,
    footer {
      display: none;
    }
    .print {
      display: block !important;
      -webkit-print-color-adjust: exact;
    }
    .display {
      display: none !important;
    }
  }
`;

function LazyLoginModal() {
  const { showLogin } = useApp();
  if (!showLogin) return null;
  return (
    <Suspense fallback={null}>
      <LoginModal />
    </Suspense>
  );
}

export default function App() {
  return (
    <SiteProvider>
      <AppProvider>
        <GlobalStyle />
        <UplinkThemePreview />
        <Navbar />
        <ToastContainer />
        <LazyLoginModal />
        <ChatDrawer />
        <Print />
        <main className="container page">
          <Suspense fallback={null}>
            <Routes>
              <Route path="/" element={<Navigate to="/home" replace />} />
              <Route path="/home" element={<Home />} />
              <Route path="/experience" element={<Experience />} />
              <Route path="/skills" element={<Skills />} />
              <Route path="/doodles" element={<Doodles />} />
              <Route path="/hobbies" element={<Hobbies />} />
              <Route path="/hobbies/:hobby" element={<Hobbies />} />
              <Route path="/contact" element={<Contact />} />
              <Route path="/posts" element={<Posts />} />
              <Route
                path="/profile"
                element={
                  <RequireUser message="Log in to see your profile.">
                    <Profile />
                  </RequireUser>
                }
              />
              <Route path="/login" element={<Navigate to="/home" replace />} />
              <Route path="/policy" element={<Policy />} />
              <Route path="/terms" element={<Terms />} />
              <Route path="/workout" element={<Workout />} />
              <Route path="/charades" element={<Charades />} />
              <Route path="/bubbles" element={<Bubbles />} />
              <Route path="/asteroids" element={<Asteroids />} />
              <Route path="/lemmings" element={<Lemmings />} />
              <Route path="/minesweeper" element={<Minesweeper />} />
              <Route path="/yahtzee" element={<Yahtzee />} />
              <Route path="/stew" element={<Stew />} />
              <Route path="/care" element={<CareTracker />} />
              <Route
                path="/karaoke"
                element={
                  <RequireUser message="Log in to host a karaoke party.">
                    <KaraokeHost />
                  </RequireUser>
                }
              />
              <Route path="/karaoke/join" element={<KaraokeJoin />} />
              <Route
                path="/karaoke/songs"
                element={
                  <RequireUser message="Log in to vet the karaoke songs.">
                    <KaraokeSongs />
                  </RequireUser>
                }
              />
              <Route path="/karaoke/:code" element={<KaraokeGuest />} />
              <Route path="/lists" element={<Lists />} />
              <Route element={<TenThingsLayout />}>
                <Route path="/tenthings" element={<TenThingsHome />} />
                <Route path="/tenthings-lists" element={<TenThingsLists />} />
                <Route element={<RequireUser message="Log in to view your game." />}>
                  <Route path="/tenthings-game/:gameId" element={<TenThingsGame />} />
                  <Route path="/tenthings-game" element={<TenThingsGame />} />
                </Route>
                <Route
                  path="/tenthings-play"
                  element={
                    <RequireUser message="Log in to play.">
                      <TenThingsPlay />
                    </RequireUser>
                  }
                />
                <Route
                  path="/tenthings-stats"
                  element={
                    <RequireUser message="Log in to view stats.">
                      <TenThingsStats />
                    </RequireUser>
                  }
                />
                <Route element={<RequireAdmin />}>
                  <Route path="/tenthings-admin" element={<TenThingsAdmin />} />
                  <Route path="/tenthings-sass" element={<TenThingsSass />} />
                  <Route path="/tenthings-review" element={<TenThingsReview />} />
                  <Route path="/tenthings-minigames" element={<TenThingsMinigames />} />
                </Route>
              </Route>
              <Route path="/google" element={<QuizGoogle />} />
              <Route path="/logos" element={<QuizLogos />} />
              <Route path="/animals" element={<QuizAnimals />} />
              <Route path="/flags" element={<QuizFlags />} />
              <Route path="/movies" element={<QuizMovies />} />
              <Route path="/skeletons" element={<QuizSkeletons />} />
              <Route path="*" element={<NotFound />} />
            </Routes>
          </Suspense>
          <UplinkPageSeo />
        </main>
        <UplinkPoweredBy />
      </AppProvider>
    </SiteProvider>
  );
}
