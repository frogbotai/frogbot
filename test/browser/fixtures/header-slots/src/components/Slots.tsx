import { slots } from '../../shared';

function stub(name: string) {
  return function Slot() {
    return <span data-slot={name}>{name}</span>;
  };
}

export const RootHeader = stub(slots.rootHeader);
export const RootActions = stub(slots.rootActions);
export const ListActions = stub(slots.listActions);
export const BoardActions = stub(slots.boardActions);
export const EditActions = stub(slots.editActions);
export const Description = stub(slots.description);
export const BeforeView = stub(slots.beforeView);
export const Toolbar = stub(slots.toolbar);
export const CreateButton = stub(slots.createButton);
export const MenuItem = stub(slots.menuItem);
export const BeforeTable = stub(slots.beforeTable);
export const AfterTable = stub(slots.afterTable);
export const AfterView = stub(slots.afterView);
export const NoResults = stub(slots.noResults);
export const BeforeNav = stub(slots.beforeNav);
export const AfterNav = stub(slots.afterNav);
export const BeforeNavSlot = stub(slots.beforeNavSlot);
export const AfterNavSlot = stub(slots.afterNavSlot);
export const BeforeAccountMenu = stub(slots.beforeAccountMenu);
export const AfterAccountMenu = stub(slots.afterAccountMenu);
