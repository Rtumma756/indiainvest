import type { Metadata } from "next";
import WebglDiagClient from "./diag-client";

export const metadata: Metadata = {
  title: "AURI WebGL Diagnostic",
  description:
    "Standalone diagnostic: tests WebGL2, the app's exact canvas attributes, GLB and Draco fetches, and THREE.WebGLRenderer on this device. Open in Safari on iPhone and screenshot the results.",
};

export default function WebglDiagPage() {
  return <WebglDiagClient />;
}
