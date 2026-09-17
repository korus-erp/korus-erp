import { useEffect, useState } from "react";
import type { DashboardData } from "../model/dashboard.types";
import { dashboardDataSource } from "../services";

type DashboardDataState =
  | { status: "loading"; data: null }
  | { status: "success"; data: DashboardData }
  | { status: "error"; data: null };

export function useDashboardData() {
  const [requestVersion, setRequestVersion] = useState(0);
  const [state, setState] = useState<DashboardDataState>({
    status: "loading",
    data: null,
  });

  useEffect(() => {
    let active = true;

    dashboardDataSource
      .getDashboardData()
      .then((data) => {
        if (active) setState({ status: "success", data });
      })
      .catch(() => {
        if (active) setState({ status: "error", data: null });
      });

    return () => {
      active = false;
    };
  }, [requestVersion]);

  const retry = () => {
    setState({ status: "loading", data: null });
    setRequestVersion((version) => version + 1);
  };

  return {
    data: state.data,
    isLoading: state.status === "loading",
    hasError: state.status === "error",
    retry,
  };
}
