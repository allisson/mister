import { actsAround, type Playback, type Quality, QualityControl } from "@mister/match-viewer";
import type { CameraName, MatchScene } from "@mister/match-viewer/scene";
import type { Exhibition } from "@mister/simulation";
import { useTranslation } from "@mister/ui";
import { type RefObject, useEffect, useRef, useState } from "react";

export type DrawFrame = (seconds: number) => void;

/**
 * The 3D picture. It starts with a canvas of its own every time, so a device that lost the graphics
 * gets them back by opening it again.
 */
export function Pitch({
  playback,
  teams,
  camera,
  hasNames,
  quality,
  drawFrame,
  onLost,
}: {
  playback: Playback;
  teams: Exhibition;
  camera: CameraName;
  hasNames: boolean;
  quality: Quality;
  /** Filled while there is something to draw on. */
  drawFrame: RefObject<DrawFrame | undefined>;
  onLost: () => void;
}) {
  const { t } = useTranslation();
  const place = useRef<HTMLDivElement>(null);
  const [scene, setScene] = useState<MatchScene>();

  useEffect(() => {
    const canvas = document.createElement("canvas");
    canvas.className = "absolute inset-0 size-full";
    place.current?.append(canvas);
    let isGone = false;
    let opened: MatchScene | undefined;
    const lose = () => {
      if (!isGone) onLost();
    };
    canvas.addEventListener("webglcontextlost", lose);
    import("@mister/match-viewer/scene")
      .then(({ MatchScene }) => {
        if (isGone) return;
        const players = (side: "home" | "away") => {
          const { club, lineup, bench } = teams[side];
          return { club, players: [...lineup, ...bench] };
        };
        opened = new MatchScene(canvas, teams.pitch, {
          home: players("home"),
          away: players("away"),
        });
        setScene(opened);
      })
      .catch((error) => {
        console.warn(error);
        lose();
      });
    return () => {
      isGone = true;
      opened?.dispose();
      setScene(undefined);
      canvas.remove();
    };
  }, [teams, onLost]);

  useEffect(() => {
    if (!scene || !place.current) return;
    const control = new QualityControl(quality);
    const element = place.current;
    const resize = () => scene.resize(element.clientWidth, element.clientHeight, control.detail);
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(element);
    let waited = 0;
    drawFrame.current = (seconds) => {
      if (control.measure(seconds)) resize();
      waited += seconds;
      // A little less than the interval, because frames do not come at exact times.
      if (waited < 0.9 / (control.detail.framesPerSecond ?? 1000)) return;
      const { footage, period, picture, replay, cuts } = playback;
      const goal = replay?.goal;
      const goalX = goal && footage.sample(period, goal.time).ball.x;
      scene.draw(footage.frame(period, picture.time), {
        camera,
        hasNames,
        acts: actsAround(footage.actsOf(period), picture.time),
        seconds: waited * Math.min(3, picture.pace),
        goalEnd: goalX === undefined ? undefined : goalX > teams.pitch.length / 2 ? 1 : -1,
        cut: cuts,
      });
      waited = 0;
    };
    return () => {
      observer.disconnect();
      drawFrame.current = undefined;
    };
  }, [scene, playback, teams, camera, hasNames, quality, drawFrame]);

  return (
    <div
      ref={place}
      role="img"
      aria-label={t("viewer.picture")}
      className="absolute inset-0 overflow-hidden bg-[#5aa349]"
    >
      {!scene && (
        <p className="absolute inset-0 flex items-center justify-center font-bold text-white">
          {t("viewer.loading")}
        </p>
      )}
    </div>
  );
}
