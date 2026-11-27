import { availabilityLabel, probeNanoAvailability } from "./ai/availability";
import { createDemoProvider } from "./ai/demoProvider";
import { createFirebaseProvider } from "./ai/firebaseProvider";
import { createProxyFallbackProvider } from "./ai/proxyCloud";
import { classifyComment } from "./ai/router";
import { SaleSession } from "./ai/saleSession";
import { initFirebase } from "./config/firebase";
import { startApp, refresh } from "./ui/app";

const root = document.querySelector<HTMLDivElement>("#app");
if (!root) throw new Error("#app is missing");

const firebase = initFirebase();
const provider = firebase.configured
  ? createProxyFallbackProvider(createFirebaseProvider(firebase.ai))
  : createDemoProvider();

let nanoReady = false;

const session = new SaleSession({
  classify: (text) =>
    classifyComment(text, {
      provider,
      nanoAvailability: nanoReady ? "available" : "unavailable",
    }),
  onUpdate: () => refresh(),
});

startApp(root, { session });

void probeNanoAvailability().then((value) => {
  nanoReady = value === "available";
  if (firebase.configured) {
    // Keep the existing classify path; availability is shown in the live drawer notice.
  }
  void availabilityLabel(value);
});
