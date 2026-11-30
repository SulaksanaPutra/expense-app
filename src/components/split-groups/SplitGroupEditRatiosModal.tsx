"use client";

import * as React from "react";
import { EditRatiosModal, type EditRatiosModalProps } from "./EditRatiosModal";

export type SplitGroupEditRatiosModalProps = EditRatiosModalProps;

export function SplitGroupEditRatiosModal(props: SplitGroupEditRatiosModalProps) {
  return <EditRatiosModal {...props} />;
}
