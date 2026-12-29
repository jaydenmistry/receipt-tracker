/** The launch screen's edge colour: also Android's own launch screen, and the status bar meanwhile. Same as --launch in globals.css. */
export const LAUNCH_NAVY = "#0c1629";

/**
 * iPhone screens in points, with their pixel density: iOS only shows a launch
 * image that fits the phone exactly. After adding one, run
 * scripts/make-launch-images.mjs.
 */
export const IPHONES: [width: number, height: number, density: 2 | 3][] = [
  [375, 667, 2], // SE, 8
  [414, 736, 3], // 8 Plus
  [375, 812, 3], // X, XS, 11 Pro, 12 mini, 13 mini
  [414, 896, 2], // XR, 11
  [414, 896, 3], // XS Max, 11 Pro Max
  [390, 844, 3], // 12, 13, 14, 16e
  [428, 926, 3], // 12 and 13 Pro Max, 14 Plus
  [393, 852, 3], // 14 Pro, 15, 16
  [430, 932, 3], // 14 Pro Max, 15 and 16 Plus
  [402, 874, 3], // 16 Pro, 17, 17 Pro, 18 Pro
  [420, 912, 3], // Air
  [440, 956, 3], // 16, 17 and 18 Pro Max
];

export const launchImage = (width: number, height: number, density: number) => `/icons/launch/${width * density}x${height * density}.png`;

export const startupImages = () =>
  IPHONES.map(([w, h, d]) => ({
    url: launchImage(w, h, d),
    media: `(device-width: ${w}px) and (device-height: ${h}px) and (-webkit-device-pixel-ratio: ${d}) and (orientation: portrait)`,
  }));

/**
 * Runs before the first paint, as text in the page. Shows the launch screen
 * only in the installed app on a phone, and only when it starts: a new start
 * has an empty sessionStorage, coming back or reloading doesn't.
 *
 * It takes over from the phone's own launch screen, so the status bar is navy
 * until the app shows through: by theme-color, and by the page's background
 * (data-launch-bar) for iOS 26, which looks at that instead. An iPhone's page
 * starts below the status bar while its launch image fills the screen;
 * --launch-top makes up the difference.
 *
 * iOS fades its launch image out as soon as Safari says the page has content,
 * which is when it's laid out: before it's drawn, over plain white. So the
 * first thing drawn is the launch screen alone (data-launch-first hides the
 * app, and a hidden body doesn't count as content). Safari only draws such a
 * page when something asked it to wait with drawing and is done: the "expect"
 * link. The app comes once that's drawn, still under the launch screen.
 */
export const LAUNCH_SCRIPT = `(function () {
  try {
    var iphone = navigator.standalone === true;
    if (!iphone && !matchMedia("(display-mode: standalone)").matches) return;
    if (!matchMedia("(pointer: coarse)").matches || sessionStorage.getItem("rt.open")) return;
    sessionStorage.setItem("rt.open", "1");
    var html = document.documentElement;
    var bar = document.createElement("meta");
    bar.name = "theme-color";
    bar.content = "${LAUNCH_NAVY}";
    document.head.prepend(bar);
    var above = screen.height - innerHeight;
    if (iphone && above > 0 && above < 100) html.style.setProperty("--launch-top", -above + "px");
    var show = function () { html.removeAttribute("data-launch-first"); };
    var drawn = function () { requestAnimationFrame(function () { requestAnimationFrame(show); }); };
    var wait;
    if (iphone) {
      wait = document.createElement("link");
      wait.rel = "expect";
      wait.href = "#launch";
      wait.setAttribute("blocking", "render");
      document.head.append(wait);
      html.setAttribute("data-launch-first", "");
      new PerformanceObserver(function (list) { if (list.getEntriesByName("first-contentful-paint").length) drawn(); }).observe({ type: "paint", buffered: true });
      setTimeout(show, 1000);
    }
    html.setAttribute("data-launch-bar", "");
    html.setAttribute("data-launch", iphone ? "iphone" : "android");
    var clear = function () {
      bar.remove();
      html.removeAttribute("data-launch-bar");
    };
    var end = function () {
      clear();
      show();
      if (wait) wait.remove();
      html.removeAttribute("data-launch");
      html.style.removeProperty("--launch-top");
    };
    addEventListener("animationstart", function (e) {
      if (e.animationName === "launch-here") setTimeout(show, 300); // in case nobody says it's drawn
      if (e.animationName === "launch-out") clear();
    });
    addEventListener("animationend", function (e) { if (e.animationName === "launch-out") end(); });
    setTimeout(end, 3000);
  } catch (e) {}
})()`;
