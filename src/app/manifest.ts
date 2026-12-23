import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Othello",
    short_name: "Othello",
    description:
      "Play tactile Othello against AI tiers, local pass-and-play, online 2-player rooms, or the daily seeded board.",
    start_url: "/",
    display: "standalone",
    background_color: "#0A1410",
    theme_color: "#065F46",
    icons: [
      {
        src: "/icon-192.png",
        sizes: "192x192",
        type: "image/png",
      },
      {
        src: "/icon-512.png",
        sizes: "512x512",
        type: "image/png",
      },
    ],
  };
}
