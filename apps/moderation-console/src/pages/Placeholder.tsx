import { useNavigate } from "react-router-dom";
import { Button } from "../components/Button";
import { Empty } from "../components/Empty";
import { Shell, type NavKey } from "../components/Shell";
import type { Area } from "../auth/state";
import { shellCopy } from "../copy/shell";

/** Stand-in for screens built by Tasks 13/14 (8a) and milestone 8b, inside the real frame. */
export function Placeholder({ area, nav, title }: { area: Area; nav?: NavKey; title: string }) {
  return (
    <Shell area={area} nav={nav} title={title}>
      <Empty icon="info" title={shellCopy.placeholder.heading} body={shellCopy.placeholder.body} />
    </Shell>
  );
}

/** Lab `noAccess`: a reviewer on an admin URL. The server refuses anyway. */
export function NoAccess() {
  const c = shellCopy.noAccess;
  const navigate = useNavigate();
  return (
    <Shell area="review" title={c.title} topRight={null}>
      <Empty icon="lock" title={c.heading} body={c.body}>
        <Button variant="pri" onClick={() => navigate("/review")}>
          {c.back}
        </Button>
      </Empty>
    </Shell>
  );
}
