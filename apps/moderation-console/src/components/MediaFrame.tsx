import { reviewCopy } from "../copy/review";
import { Icon } from "./Icon";
import { Pill } from "./Pill";

const c = reviewCopy.task;

/**
 * Lab `.c-frame`: the review image, blurred and grayscale until revealed (fork 8).
 * The blur is a wellbeing measure; the access control is the claim. No drag, no
 * context menu; `src` is a short-lived ticket URL the page drops on leave.
 */
export function MediaFrame({
  src,
  revealed,
  colour,
  graphic,
  onError,
}: {
  src: string | null;
  revealed: boolean;
  colour: boolean;
  graphic: boolean;
  onError: () => void;
}) {
  const filter = !revealed ? " blur" : colour ? "" : " gray";
  return (
    <div className="c-frame" onContextMenu={(e) => e.preventDefault()}>
      <div className={`img${filter}`}>
        {src && <img src={src} alt="" draggable={false} referrerPolicy="no-referrer" onError={onError} />}
      </div>
      {graphic && (
        <div className="graphic">
          <Icon name="alert" />
          {c.graphic}
        </div>
      )}
      <div className="stamp">
        <Pill color="#fff" bg="rgba(255,255,255,.12)">
          {!revealed ? c.stamp.blurred : colour ? c.stamp.colour : c.stamp.gray}
        </Pill>
      </div>
      {!revealed && (
        <div className="veil">
          <span className="ring">
            <Icon name="eyeoff" size={26} />
          </span>
          <b>{c.veil}</b>
          <span>{graphic ? c.veilHold : c.veilHint}</span>
        </div>
      )}
    </div>
  );
}
