import type { Cover } from "../core/covers.ts";
import bridge from "./covers/featured/bridge.webp?url&no-inline";
import cinema from "./covers/featured/cinema.webp?url&no-inline";
import desert from "./covers/featured/desert.webp?url&no-inline";
import fairground from "./covers/featured/fairground.webp?url&no-inline";
import forest from "./covers/featured/forest.webp?url&no-inline";
import lighthouse from "./covers/featured/lighthouse.webp?url&no-inline";
import mountain from "./covers/featured/mountain.webp?url&no-inline";
import road from "./covers/featured/road.webp?url&no-inline";
import bridgeThumbnail from "./covers/thumbnails/bridge.webp?url&no-inline";
import cinemaThumbnail from "./covers/thumbnails/cinema.webp?url&no-inline";
import desertThumbnail from "./covers/thumbnails/desert.webp?url&no-inline";
import fairgroundThumbnail from "./covers/thumbnails/fairground.webp?url&no-inline";
import forestThumbnail from "./covers/thumbnails/forest.webp?url&no-inline";
import lighthouseThumbnail from "./covers/thumbnails/lighthouse.webp?url&no-inline";
import mountainThumbnail from "./covers/thumbnails/mountain.webp?url&no-inline";
import roadThumbnail from "./covers/thumbnails/road.webp?url&no-inline";

export const LARGE_ARTWORK: Readonly<Record<Cover, string>> = {
  road,
  lighthouse,
  cinema,
  desert,
  bridge,
  mountain,
  fairground,
  forest,
};

export const THUMBNAIL_ARTWORK: Readonly<Record<Cover, string>> = {
  road: roadThumbnail,
  lighthouse: lighthouseThumbnail,
  cinema: cinemaThumbnail,
  desert: desertThumbnail,
  bridge: bridgeThumbnail,
  mountain: mountainThumbnail,
  fairground: fairgroundThumbnail,
  forest: forestThumbnail,
};
