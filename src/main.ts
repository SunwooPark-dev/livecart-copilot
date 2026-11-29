import { probeNanoAvailability } from "./ai/availability";
import { createDemoProvider } from "./ai/demoProvider";
import { createFirebaseProvider } from "./ai/firebaseProvider";
import { createProxyFallbackProvider } from "./ai/proxyCloud";
import { classifyComment } from "./ai/router";
import { SaleSession } from "./ai/saleSession";
import { initFirebase } from "./config/firebase";
import { startApp, refresh } from "./ui/app";
import { createHybridState } from "./ui/hybrid";

const root = document.querySelector<HTMLDivElement>("#app");
if (!root) throw new Error("#app is missing");

const firebase = initFirebase();
const provider = firebase.configured
  ? createProxyFallbackProvider(createFirebaseProvider(firebase.ai))
  : createDemoProvider();

const hybridState = createHybridState(firebase.configured);

const session = new SaleSession({
  classify: (text) =>
    classifyComment(text, {
      provider,
      nanoAvailability: hybridState.nano,
      simulateNanoUnavailable: hybridState.simulateNanoUnavailable,
    }),
  onUpdate: () => refresh(),
});

startApp(root, { session, provider, hybridState });

void probeNanoAvailability().then((value) => {
  hybridState.nano = value;
  refresh();
});
