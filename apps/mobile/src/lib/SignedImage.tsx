import { useState } from "react";
import { Image, type ImageProps } from "react-native";
import { resignOnce } from "./resignOnce";

/** Re-signs through the visibility-checked view (media_items_visible); null => keep the blank image. */
export type ResignMedia = (mediaId: string) => Promise<string | null>;

/** An <Image> of signed media that re-signs once when its URL has expired. */
export function SignedImage({
  mediaId,
  uri,
  resign,
  ...rest
}: Omit<ImageProps, "source" | "onError"> & { mediaId: string; uri: string; resign: ResignMedia }) {
  const [tried] = useState(() => new Set<string>());
  const [fresh, setFresh] = useState<{ from: string; uri: string } | null>(null);
  const shown = fresh?.from === uri ? fresh.uri : uri;
  return (
    <Image
      {...rest}
      source={{ uri: shown }}
      onError={() => resignOnce(tried, uri, () => resign(mediaId), (u) => setFresh({ from: uri, uri: u }))}
    />
  );
}
