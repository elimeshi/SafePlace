import type { ReactNode } from "react";
import { Image, Pressable, View } from "react-native";
import { theme } from "../theme";
import { GRID_COLUMNS, GRID_GAP, gridTileGround } from "./Profile.styles";

export interface PhotoGridTile {
  key: string;
  /** Signed URI of the first media item this viewer may see (05 §2.6.2); filtered media never reaches the grid. */
  uri?: string;
  /** Replaces the <Image> (a local stand-in). */
  slot?: ReactNode;
}

export interface PhotoGridProps {
  tiles: readonly PhotoGridTile[];
  onPressTile?: (key: string) => void;
}

/**
 * Lab `.pgrid` (Q4): square tiles, three columns, 2px gutters, full width.
 * Rows of flex-1 squares give the lab's fractional `1fr` widths without
 * measuring (a short last row keeps its size via empty cells).
 */
export function PhotoGrid({ tiles, onPressTile }: PhotoGridProps) {
  const rows: PhotoGridTile[][] = [];
  for (let i = 0; i < tiles.length; i += GRID_COLUMNS) rows.push(tiles.slice(i, i + GRID_COLUMNS));
  return (
    <View style={{ gap: GRID_GAP, backgroundColor: theme.colors.surface }} testID="photo-grid">
      {rows.map((row, r) => (
        <View key={r} style={{ flexDirection: "row", gap: GRID_GAP }}>
          {row.map((t) => (
            <Pressable
              key={t.key}
              accessibilityRole="imagebutton"
              disabled={!onPressTile}
              onPress={() => onPressTile?.(t.key)}
              style={{ flex: 1, aspectRatio: 1, overflow: "hidden", backgroundColor: gridTileGround }}
            >
              {t.slot ?? (t.uri ? <Image source={{ uri: t.uri }} style={{ width: "100%", height: "100%" }} resizeMode="cover" /> : null)}
            </Pressable>
          ))}
          {Array.from({ length: GRID_COLUMNS - row.length }, (_, i) => (
            <View key={`pad-${i}`} style={{ flex: 1 }} />
          ))}
        </View>
      ))}
    </View>
  );
}
