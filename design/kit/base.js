// Only for watching a page live with `vlog-cut show`: it picks a shape and fits the frame into the window. The recorder does without.
if (!window.studio) {
    const root = document.documentElement, ask = new URLSearchParams(location.search).get("shape");
    const first = (root.dataset.shapes ?? "16x9").split(" ")[0];
    root.dataset.shape = ask ?? (innerWidth < innerHeight ? "9x16" : first);
    const fit = () => {
        const body = document.body, k = Math.min(innerWidth / body.offsetWidth, innerHeight / body.offsetHeight);
        body.style.zoom = document.querySelector(".slide") ? "" : k;
        root.style.background = "#111";
        body.style.marginInline = "auto";
    };
    addEventListener("resize", fit);
    addEventListener("DOMContentLoaded", fit);
}
