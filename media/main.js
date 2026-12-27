import { startLoader } from "./loader.js";

// Parsing the icon data and rendering the view is heavy, so the loader is painted before app.js is even requested.
const nextPaint = () => new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve)));

const stopLoader = startLoader();
try {
  await nextPaint();
  await import("./app.js");
  await nextPaint();
} catch (error) {
  stopLoader();
  throw error;
}
