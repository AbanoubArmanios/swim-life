/* =============================================================================
 * app.js — Application entry point & router
 * -----------------------------------------------------------------------------
 * Boots the store, renders the home leaderboard, and routes between the home
 * screen, the trainee dashboard and the trainer dashboard. Also registers the
 * service worker so the app works offline as a PWA.
 * ========================================================================== */

const App = (() => {
  const { el, gauge, progressBar, photoOf, toast } = UI;
  let mount; // the #app container

  /* ------------------------------- Boot --------------------------------- */
  async function boot() {
    mount = document.getElementById("app");
    await Store.init();

    // Re-render the home screen automatically when data changes while it is open.
    Store.subscribe(() => {
      if (currentRoute === "home") goHome(false);
    });

    hideSplash();
    goHome();
    registerSW();
  }

  let currentRoute = "home";

  /* ------------------------------ Routing ------------------------------- */
  function goHome(scroll = true) {
    currentRoute = "home";
    renderHome();
    if (scroll) mount.scrollTop = 0;
  }

  function openTrainee(id) {
    currentRoute = "trainee";
    TraineeView.render(id, mount);
  }

  function openTrainer() {
    currentRoute = "trainer";
    TrainerView.render(mount);
  }

  /* --------------------------- Home leaderboard ------------------------- */
  function renderHome() {
    const players = Store.ranked();
    const top = players[0];
    const avg =
      Math.round(
        players.reduce((s, p) => s + Store.overall(p), 0) / players.length
      ) || 0;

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
    root.append(
      el("section.stat-strip.glass", {}, [
        stripStat("MEMBERS", players.length, ""),
        stripStat("AVG OVERALL", avg, ""),
        stripStat("TOP MEMBER", top ? top.name.split(" ")[0] : "-", "", true),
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

    /* Members live in a slide-out side tab, not on the home. */
    root.append(
      el("button.members-fab", { onClick: openMembersDrawer }, [
        el("span.members-fab-ico", { text: "👥" }),
        el("span", { text: `Members · ${players.length}` }),
      ])
    );

    mount.innerHTML = "";
    mount.append(root);
  }

  /* The six training pillars Coach John builds every program on. */
  const PILLARS = [
    { label: "Stability", img: "./pillar0.jpg?v=8" },
    { label: "Mobility", img: "./pillar1.jpg?v=8" },
    { label: "Endurance", img: "./pillar2.jpg?v=8" },
    { label: "Strength", img: "./pillar3.jpg?v=8" },
    { label: "Corrective Exercise", img: "./pillar4.jpg?v=8" },
    { label: "Strength & Conditioning", img: "./pillar5.jpg?v=8" },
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
    ["./g1.jpg?v=8", "./g2.jpg?v=8", "./g4.jpg?v=8", "./g5.jpg?v=8"].forEach((src) =>
      gal.append(el("div.gal-item", {}, [el("img", { src, alt: "Coach John", loading: "lazy" })]))
    );
    const video = el("video.promo-video", {
      src: "./promo.mp4",
      poster: "./promo_poster.jpg?v=8",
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

  /* Slide-in members roster (side tab). */
  function openMembersDrawer() {
    const overlay = el("div.drawer-overlay");
    const close = () => { overlay.classList.remove("open"); setTimeout(() => overlay.remove(), 300); };
    const list = el("div.drawer-list");
    Store.ranked().forEach((p) => {
      list.append(
        el("button.roster-row", { onClick: () => { close(); Auth.loginTrainee(p, () => openTrainee(p.id)); } }, [
          el("span.roster-rank", { text: "#" + p._rank }),
          el("img.roster-img", { src: photoOf(p), alt: p.name, loading: "lazy" }),
          el("div.roster-info", {}, [
            el("div.roster-name", { text: p.name }),
            el("div.roster-sub", { text: `STR ${p.strength} · END ${p.endurance} · MOB ${p.mobility}` }),
          ]),
          el("div.roster-ovr", {}, [
            el("div.roster-ovr-num", { text: String(Store.overall(p)) }),
            el("div.roster-ovr-lbl", { text: "OVR" }),
          ]),
        ])
      );
    });
    const drawer = el("div.drawer", {}, [
      el("div.drawer-head", {}, [
        el("h2", { text: "Members" }),
        el("button.modal-close", { text: "✕", onClick: close }),
      ]),
      el("div.drawer-hint", { text: "Tap a member to log in" }),
      list,
    ]);
    overlay.append(drawer);
    overlay.addEventListener("click", (e) => { if (e.target === overlay) close(); });
    document.body.append(overlay);
    requestAnimationFrame(() => overlay.classList.add("open"));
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

  /* Podium for top 3 athletes */
  function buildPodium(top3) {
    const order = [top3[1], top3[0], top3[2]]; // 2nd, 1st, 3rd for visual podium
    const classes = ["silver", "gold", "bronze"];
    const podium = el("div.podium");
    order.forEach((p, i) => {
      if (!p) return;
      const place = classes[i];
      podium.append(
        el("button.podium-col", {
          class: place,
          onClick: () => Auth.loginTrainee(p, () => openTrainee(p.id)),
        }, [
          el("div.podium-medal", { text: place === "gold" ? "🥇" : place === "silver" ? "🥈" : "🥉" }),
          el("img.podium-photo", { src: photoOf(p), alt: p.name }),
          el("div.podium-name", { text: p.name.split(" ")[0] }),
          el("div.podium-score", { text: String(Store.overall(p)) }),
          el("div.podium-bar", { class: place }),
        ])
      );
    });
    return podium;
  }

  /* Individual player card */
  function playerCard(p, index) {
    const overall = Store.overall(p);
    const pct = Store.completion(p);

    // Photo-forward athlete card: big real photo on top, data below.
    const card = el("button.player-card", {
      style: `animation-delay:${index * 55}ms`,
      onClick: () => Auth.loginTrainee(p, () => openTrainee(p.id)),
    }, [
      el("div.pc-img", {}, [
        el("img", { src: photoOf(p), alt: p.name, loading: "lazy" }),
        el("div.pc-rank", { text: "#" + p._rank }),
        el("div.pc-overall", {}, [
          el("div.pc-overall-num", { text: String(overall) }),
          el("div.pc-overall-lbl", { text: "OVERALL" }),
        ]),
      ]),
      el("div.pc-body", {}, [
        el("div.pc-name", { text: p.name }),
        el("div.pc-age", { text: `Age ${p.age} · ${p.height}cm · ${p.weight}kg` }),
        el("div.pc-stats", {}, [
          miniStat("STR", p.strength, "var(--primary)"),
          miniStat("END", p.endurance, "var(--amber)"),
          miniStat("MOB", p.mobility, "var(--indigo)"),
        ]),
      ]),
    ]);
    return card;
  }

  function miniStat(label, value, color) {
    return el("div.mini-stat", {}, [
      el("div.mini-head", {}, [
        el("span.mini-label", { text: label }),
        el("span.mini-val", { text: String(value) }),
      ]),
      progressBar(value, { color }),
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
      window.addEventListener("load", () => {
        navigator.serviceWorker
          .register("./service-worker.js")
          .catch((e) => console.warn("SW registration failed", e));
      });
    }
  }

  return { boot, goHome, openTrainee, openTrainer };
})();

document.addEventListener("DOMContentLoaded", () => App.boot());
