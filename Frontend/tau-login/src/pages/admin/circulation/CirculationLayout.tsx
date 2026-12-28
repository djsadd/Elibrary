import { NavLink, Outlet } from "react-router-dom";
import { tc } from "@/features/circulation/api";
import { useLangVersion } from "@/pages/insights/shared";
import "@/styles/circulation.css";

const TABS = [["", "desk"], ["loans", "loans"], ["copies", "copies"], ["stats", "stats"], ["rules", "rules"]] as const;

export default function CirculationLayout() {
  useLangVersion();
  return (
    <div className="circ">
      <nav className="circ-tabs" aria-label={tc("nav")}>
        {TABS.map(([to, key]) => <NavLink key={key} to={to ? `/admin/circulation/${to}` : "/admin/circulation"} end={!to}>{tc(`tabs.${key}`)}</NavLink>)}
      </nav>
      <Outlet />
    </div>
  );
}
