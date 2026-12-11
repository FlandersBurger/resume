import { Link, useNavigate } from "react-router-dom";
import styled from "styled-components";
import { useApp } from "../context/AppContext";
import { useState, useEffect, useRef } from "react";
import { useSite, useText } from "../services/site";

const NavbarToggle = styled.button`
  flex-direction: column;
  justify-content: center;
  align-items: center;
  gap: 5px;
  width: 40px;
  height: 40px;
  padding: 0;
  background: transparent !important;
  border: none !important;
  box-shadow: none !important;
  cursor: pointer;
  @media (max-width: 767px) {
    display: flex !important;
  }
  &:focus {
    outline: none;
    background: transparent !important;
  }
`;

const HamBar = styled.span<{ $open: boolean; $which: number }>`
  display: block;
  width: 20px;
  height: 2px;
  background: var(--text-muted);
  border-radius: 1px;
  transition:
    transform 0.25s ease,
    opacity 0.2s ease;
  ${({ $open, $which }) =>
    $open &&
    ($which === 0
      ? "transform: translateY(7px) rotate(45deg);"
      : $which === 1
        ? "opacity: 0; transform: scaleX(0);"
        : "transform: translateY(-7px) rotate(-45deg);")}
`;

const ProfileImg = styled.img`
  max-height: 40px;
`;

const Overlay = styled.div<{ $open: boolean }>`
  display: none;
  @media (max-width: 767px) {
    display: block;
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.4);
    z-index: 99998;
    opacity: ${(p) => (p.$open ? 1 : 0)};
    pointer-events: ${(p) => (p.$open ? "auto" : "none")};
    transition: opacity 0.25s ease;
  }
`;

const Drawer = styled.div<{ $open: boolean }>`
  display: none;
  @media (max-width: 767px) {
    display: flex;
    flex-direction: column;
    position: fixed;
    top: 0;
    left: 0;
    bottom: 0;
    width: 240px;
    background: var(--bg);
    border-right: 1px solid var(--border);
    z-index: 99999;
    transform: translateX(${(p) => (p.$open ? "0" : "-100%")});
    transition: transform 0.25s ease;
    overflow-y: auto;
    padding-top: 66px;
  }
`;

const DrawerNav = styled.ul`
  list-style: none;
  padding: 0;
  margin: 0;
  width: 100%;
  a,
  span {
    display: block;
    padding: 10px 20px;
    color: var(--text);
    text-decoration: none;
    cursor: pointer;
    &:hover {
      background: var(--surface);
      color: var(--link);
    }
  }
`;

const DrawerDivider = styled.li`
  border-top: 1px solid var(--border-soft);
`;

const ThemeToggle = styled.a`
  cursor: pointer;
`;

const ChatLink = styled.a`
  cursor: pointer;
  position: relative;
`;

const UnreadBadge = styled.span`
  position: absolute;
  top: 8px;
  right: 2px;
  min-width: 16px;
  height: 16px;
  padding: 0 4px;
  border-radius: 8px;
  background: var(--alert-badge);
  color: var(--on-fill);
  font-size: 10px;
  font-weight: 700;
  line-height: 16px;
  text-align: center;
`;

function Dropdown({ label, children }: { label: React.ReactNode; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLLIElement>(null);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  return (
    <li ref={ref} className={`dropdown${open ? " open" : ""}`}>
      <a
        className="dropdown-toggle"
        role="button"
        style={{ cursor: "pointer" }}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((o) => !o);
        }}
      >
        {label}
      </a>
      <ul className="dropdown-menu" onClick={() => setOpen(false)}>
        {children}
      </ul>
    </li>
  );
}

export function Navbar() {
  const {
    currentUser,
    logout,
    openLogin,
    loginLoading,
    openChat,
    unreadChat,
    adminMode,
    toggleAdminMode,
    darkMode,
    toggleDarkMode,
  } = useApp();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);
  const { nav } = useSite();
  const t = useText();
  const links = nav.filter((link) => link.group === "navbar");
  const onOff = (on: boolean) => `${t("nav.admin_mode")}: ${t(on ? "nav.on" : "nav.off")}`;
  const chatLabel = unreadChat ? t("nav.chat_unread", { count: unreadChat }) : t("nav.chat");

  return (
    <>
      <Overlay $open={mobileOpen} onClick={() => setMobileOpen(false)} />
      <Drawer $open={mobileOpen} onClick={() => setMobileOpen(false)}>
        <DrawerNav>
          {links.map((link) => (
            <li key={link.path}>
              <Link to={link.path}>{link.label}</Link>
            </li>
          ))}
          <DrawerDivider />
          <li>
            <span onClick={toggleDarkMode}>{darkMode ? t("nav.light_mode") : t("nav.dark_mode")}</span>
          </li>
          <li>
            <span onClick={() => window.print()}>{t("nav.print")}</span>
          </li>
          {currentUser ? (
            <>
              <li>
                <Link to="/profile">{t("nav.profile")}</Link>
              </li>
              {currentUser.admin && (
                <li>
                  <span onClick={toggleAdminMode}>{onOff(adminMode)}</span>
                </li>
              )}
              <li>
                <span
                  onClick={() => {
                    logout();
                    navigate("/home");
                  }}
                >
                  {t("nav.logout")}
                </span>
              </li>
            </>
          ) : (
            <li>
              <span onClick={loginLoading ? undefined : openLogin}>{loginLoading ? "..." : t("nav.login")}</span>
            </li>
          )}
        </DrawerNav>
      </Drawer>
      <nav className="navbar navbar-default navbar-fixed-top">
        <div className="container-fluid">
          <div className="navbar-header">
            <NavbarToggle
              type="button"
              className="navbar-toggle"
              aria-label={t("nav.toggle")}
              aria-expanded={mobileOpen}
              onClick={() => setMobileOpen((o) => !o)}
            >
              <HamBar $open={mobileOpen} $which={0} />
              <HamBar $open={mobileOpen} $which={1} />
              <HamBar $open={mobileOpen} $which={2} />
            </NavbarToggle>
            <Link className="navbar-brand" to="/home">
              {t("nav.brand")}
            </Link>
          </div>
          <div className="navbar-collapse collapse" id="navbar-collapse">
            <ul className="nav navbar-nav">
              {links.map((link) => (
                <li key={link.path}>
                  <Link to={link.path}>{link.label}</Link>
                </li>
              ))}
            </ul>
            <ul className="nav navbar-nav navbar-right">
              <li>
                <ThemeToggle
                  role="button"
                  title={darkMode ? t("nav.switch_light") : t("nav.switch_dark")}
                  aria-label={darkMode ? t("nav.switch_light") : t("nav.switch_dark")}
                  onClick={toggleDarkMode}
                >
                  <i className={`fa ${darkMode ? "fa-sun" : "fa-moon"}`} />
                </ThemeToggle>
              </li>
              {currentUser && (
                <li>
                  <ChatLink role="button" title={chatLabel} aria-label={chatLabel} onClick={openChat}>
                    <i className="fa fa-comments" />
                    {unreadChat > 0 && <UnreadBadge>{unreadChat > 9 ? "9+" : unreadChat}</UnreadBadge>}
                  </ChatLink>
                </li>
              )}
              <li>
                <a
                  role="button"
                  style={{ cursor: "pointer" }}
                  title={t("nav.print")}
                  aria-label={t("nav.print")}
                  onClick={() => window.print()}
                >
                  <i className="fa fa-print" />
                </a>
              </li>
              {currentUser ? (
                <Dropdown
                  label={
                    currentUser.photoURL ? (
                      <ProfileImg
                        src={currentUser.photoURL}
                        alt={currentUser.username}
                        className="img-circle"
                        style={{ height: 34, width: 34, marginTop: -7, marginBottom: -7 }}
                      />
                    ) : (
                      <i className="fa fa-user" />
                    )
                  }
                >
                  <li>
                    <Link to="/profile">{t("nav.profile")}</Link>
                  </li>
                  <li>
                    <Link to="/policy">{t("nav.privacy")}</Link>
                  </li>
                  <li>
                    <Link to="/terms">{t("nav.terms")}</Link>
                  </li>
                  {currentUser.admin && (
                    <>
                      <li role="separator" className="divider" />
                      <li>
                        <a role="button" style={{ cursor: "pointer" }} onClick={toggleAdminMode}>
                          {onOff(adminMode)}
                        </a>
                      </li>
                    </>
                  )}
                  <li role="separator" className="divider" />
                  <li>
                    <a
                      role="button"
                      style={{ cursor: "pointer" }}
                      onClick={() => {
                        logout();
                        navigate("/home");
                      }}
                    >
                      {t("nav.logout")}
                    </a>
                  </li>
                </Dropdown>
              ) : (
                <li>
                  <a
                    role="button"
                    aria-label={t("nav.login")}
                    style={{ cursor: loginLoading ? "default" : "pointer" }}
                    onClick={loginLoading ? undefined : openLogin}
                  >
                    {loginLoading ? <i className="fa fa-spinner fa-spin" /> : t("nav.login")}
                  </a>
                </li>
              )}
            </ul>
          </div>
        </div>
      </nav>
    </>
  );
}
