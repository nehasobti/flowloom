"use client";

import { createContext, useContext } from "react";

export interface CanvasEditorActions {
  canEdit: boolean;
  hasTrigger: boolean;
  onDuplicateNode: (nodeId: string) => void;
  onDeleteNode: (nodeId: string) => void;
}

const DEFAULT_ACTIONS: CanvasEditorActions = {
  canEdit: false,
  hasTrigger: false,
  onDuplicateNode: () => {},
  onDeleteNode: () => {},
};

export const CanvasEditorContext = createContext<CanvasEditorActions>(DEFAULT_ACTIONS);

export function useCanvasEditorActions(): CanvasEditorActions {
  return useContext(CanvasEditorContext);
}
