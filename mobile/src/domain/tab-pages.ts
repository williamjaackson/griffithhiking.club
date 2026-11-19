type TabState = {
  routeNames: string[];
  routes: { name: string; key: string }[];
  index: number;
};

export function tabPages<T>(state: TabState, descriptors: Record<string, T>) {
  // SDK 58 stores only visited tabs in state.routes. Unvisited descriptors
  // are keyed by route name. Use registration order for the physical pager.
  const pages = state.routeNames.map((name) => {
    const visited = state.routes.find((route) => route.name === name);
    return { name, descriptor: descriptors[visited?.key ?? name] };
  });
  const activeIndex = Math.max(
    0,
    state.routeNames.indexOf(state.routes[state.index]?.name),
  );
  return { pages, activeIndex };
}
