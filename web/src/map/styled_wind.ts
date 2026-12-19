interface Size { width: number; height: number }

export const WIND_ANCHORS: Readonly<Record<string, { hubX: number; hubY: number; baseX: number; rotorX: number; rotorY: number }>> = {
  cosy: { hubX: 0.26, hubY: 0.12, baseX: 0.5, rotorX: 0.5, rotorY: 0.63 },
  minimal: { hubX: 0.23, hubY: 0.17, baseX: 0.5, rotorX: 0.5, rotorY: 0.63 },
  swiss: { hubX: 0.25, hubY: 0.14, baseX: 0.5, rotorX: 0.5, rotorY: 0.63 },
};

/** Place the tower foot at the network node and rotate about the nacelle hub. */
export function windSpriteLayout(style: string, tower: Size, rotor: Size, x: number, y: number, radius: number) {
  const anchor = WIND_ANCHORS[style];
  if (!anchor) return null;
  const scale = Math.min(radius * 2 / tower.width, radius * 1.8 / tower.height);
  const towerWidth = tower.width * scale, towerHeight = tower.height * scale;
  const towerX = x - towerWidth * anchor.baseX, towerY = y - towerHeight;
  const rotorWidth = radius * 1.8, rotorHeight = rotorWidth * rotor.height / rotor.width;
  return {
    towerX, towerY, towerWidth, towerHeight,
    hubX: towerX + towerWidth * anchor.hubX,
    hubY: towerY + towerHeight * anchor.hubY,
    rotorX: -rotorWidth * anchor.rotorX,
    rotorY: -rotorHeight * anchor.rotorY,
    rotorWidth, rotorHeight,
  };
}
