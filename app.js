/* =============================================================================
 * app.js — Application entry point & router
 * -----------------------------------------------------------------------------
 * Boots the store, renders the home screen, and routes between the home
 * screen, the trainee dashboard and the trainer dashboard. Also registers the
 * service worker so the app works offline as a PWA.
 * ========================================================================== */

const App = (() => {
  const { el } = UI;
  let mount; // the #app container

  /* ------------------------------- Boot --------------------------------- */
  async function boot() {
    mount = document.getElementById("app");
    const session = await Store.init();

    Store.subscribe(onChange);
    // A save that fails (no internet, no permission) is always reported.
    window.addEventListener("unhandledrejection", (e) => {
      if (e.reason && e.reason.code) { e.preventDefault(); UI.toast(Store.explain(e.reason), "info"); }
    });

    hideSplash();
    if (session && session.role === "coach") openTrainer();
    else if (session && Store.getPlayer(session.id)) openTrainee(session.id);
    else goHome();
    registerSW();
  }

  let currentRoute = "home";
  let currentId = null;

  /** Live updates from other devices. Never redraw under an open window. */
  function onChange(kind) {
    if (kind === "signed-out") {
      document.querySelectorAll(".modal-overlay").forEach((m) => m.remove());
      goHome();
      UI.toast("You have been logged out", "info");
      return;
    }
    Chat.refreshBadges();
    if (kind === "public" && currentRoute === "home") goHome(false);
    if (["members", "codes", "ranks"].includes(kind)) refresh();
  }

  function refresh() {
    if (document.querySelector(".modal-overlay.open")) return;
    const top = mount.scrollTop;
    if (currentRoute === "trainee" && Store.getPlayer(currentId)) openTrainee(currentId);
    else if (currentRoute === "trainer") openTrainer();
    else return;
    mount.scrollTop = top;
  }

  async function logout() {
    goHome();
    await Store.logout();
  }

  /* ------------------------------ Routing ------------------------------- */
  function goHome(scroll = true) {
    currentRoute = "home";
    renderHome();
    if (scroll) mount.scrollTop = 0;
  }

  function openTrainee(id) {
    currentRoute = "trainee";
    currentId = id;
    TraineeView.render(id, mount);
  }

  function openTrainer() {
    currentRoute = "trainer";
    TrainerView.render(mount);
  }

  /* --------------------------- Home ------------------------- */
  function renderHome() {
    const totals = Store.publicStats; // numbers only, never names

    const root = el("div.home");

    /* Header / brand */
    root.append(
      el("header.home-hero", {}, [
        el("div.hero-shade", {}, [
          el("div.hero-top", {}, [
            el("div.brand-left", {}, [
              el("div.logo", {}, [el("span", { text: "🏋" })]),
              el("div", {}, [
                el("div.brand-name", { text: "FITNESS LIFE" }),
                el("div.brand-tag", { text: "BY COACH JOHN KAMEL" }),
              ]),
            ]),
            el("button.btn.trainer-btn.coach-btn", {
              onClick: () => Auth.loginTrainer(() => openTrainer()),
            }, [
              el("img.coach-mini", { src: "./coach.jpg", alt: "Coach John", loading: "lazy" }),
              el("span", { text: "Coach Login" }),
            ]),
          ]),
          el("div.hero-copy", {}, [
            el("div.hero-kicker", { text: "REAL COACHING · REAL RESULTS" }),
            el("h1.hero-head", { text: "TRAIN WITH COACH JOHN" }),
          ]),
        ]),
      ])
    );

    /* Hero stat strip */
    if (totals && totals.members) root.append(
      el("section.stat-strip.glass", {}, [
        stripStat("MEMBERS", totals.members, ""),
        stripStat("AVG OVERALL", totals.avg, ""),
        stripStat("PILLARS", PILLARS.length, ""),
      ])
    );

    /* Training pillars — Coach John's method */
    root.append(
      el("div.section-head", {}, [
        el("h2", { text: "Training Pillars" }),
        el("span.muted", { text: "Coach John's method" }),
      ])
    );
    root.append(buildPillars());

    /* Coach John gallery + promo video */
    root.append(buildShowcase());

    root.append(
      el("footer.foot", {}, [
        el("span", { text: "Fitness Life · by Coach John Kamel" }),
      ])
    );

    /* Always-visible login tab, pinned to the bottom of the screen. */
    root.append(
      el("nav.login-tab", { "aria-label": "Login" }, [
        el("button.btn.primary.member-login", {
          onClick: () => Auth.loginMember((id) => openTrainee(id)),
        }, [el("span", { text: "Member Login" })]),
      ])
    );

    mount.innerHTML = "";
    mount.append(root);
  }

  /* The six training pillars Coach John builds every program on. */
  const PILLARS = [
    { label: "Stability", img: "./pillar0.jpg?v=9" },
    { label: "Strength", img: "./pillar1.jpg?v=9" },
    { label: "Mobility", img: "./pillar2.jpg?v=9" },
    { label: "Endurance", img: "./pillar3.jpg?v=9" },
    { label: "Strength & Conditioning", img: "./pillar4.jpg?v=9" },
    { label: "Corrective Exercises", img: "./pillar5.jpg?v=9" },
  ];

  /* Real-photo pillar tiles: gym photo with a label over a dark gradient. */
  function buildPillars() {
    const grid = el("div.pillar-grid");
    PILLARS.forEach((p, i) =>
      grid.append(
        el("div.pillar-card", { style: `animation-delay:${i * 55}ms` }, [
          el("img.pillar-img", { src: p.img, alt: p.label, loading: "lazy" }),
          el("div.pillar-label", { text: p.label }),
        ])
      )
    );
    return grid;
  }

  /* Coach John gallery (real photos) + promo video. */
  function buildShowcase() {
    const gal = el("div.gallery");
    ["./g1.jpg?v=9", "./g2.jpg?v=9", "./g4.jpg?v=9", "./g5.jpg?v=9"].forEach((src) =>
      gal.append(el("div.gal-item", {}, [el("img", { src, alt: "Coach John", loading: "lazy" })]))
    );
    const video = el("video.promo-video", {
      src: "./promo.mp4",
      poster: "./promo_poster.jpg?v=9",
      controls: "true",
      playsinline: "true",
      preload: "none",
    });
    return el("div", {}, [
      el("div.section-head", {}, [
        el("h2", { text: "Meet Coach John" }),
        el("span.muted", { text: "Real coaching, real results" }),
      ]),
      gal,
      el("div.promo-wrap", {}, [video]),
    ]);
  }

  function stripStat(label, value, suffix, highlight) {
    const valNode = el("div.strip-val", { class: highlight ? "hl" : "" });
    if (typeof value === "number") UI.countUp(valNode, value, { suffix });
    else valNode.textContent = value;
    return el("div.strip-item", {}, [
      valNode,
      el("div.strip-label", { text: label }),
    ]);
  }

  /* ------------------------------ Splash -------------------------------- */
  function hideSplash() {
    const s = document.getElementById("splash");
    if (s) {
      s.classList.add("hide");
      setTimeout(() => s.remove(), 600);
    }
  }

  /* --------------------------- Service worker --------------------------- */
  function registerSW() {
    if ("serviceWorker" in navigator) {
      const register = () =>
        navigator.serviceWorker
          .register("./service-worker.js")
          .catch((e) => console.warn("SW registration failed", e));
      // boot() is async, so the load event has often fired already.
      if (document.readyState === "complete") register();
      else window.addEventListener("load", register);
    }
  }

  return { boot, goHome, logout, refresh, openTrainee, openTrainer };
})();

document.addEventListener("DOMContentLoaded", () => App.boot());
