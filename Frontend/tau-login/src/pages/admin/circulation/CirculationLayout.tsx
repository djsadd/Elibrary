import { NavLink, Outlet } from "react-router-dom";
import DashboardHeader from "@/components/layout/DashboardHeader";
import { tc } from "@/features/circulation/api";
import { useLangVersion } from "@/pages/insights/shared";
import "@/styles/circulation.css";

const TABS = [["", "desk"], ["loans", "loans"], ["copies", "copies"], ["stats", "stats"], ["rules", "rules"]] as const;

export default function CirculationLayout() {
  useLangVersion();
  return (
    <div className="space-y-4">
      <DashboardHeader />
      <div className="page-heading"><h1>{tc("nav")}</h1></div>
      <div className="circ">
      <nav className="circ-tabs" aria-label={tc("nav")}>
        {TABS.map(([to, key]) => <NavLink key={key} to={to ? `/circulation/${to}` : "/circulation"} end={!to}>{tc(`tabs.${key}`)}</NavLink>)}
      </nav>
      <Outlet />
      </div>
    </div>
  );
}
