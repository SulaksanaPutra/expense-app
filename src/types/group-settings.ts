export interface GroupSetting {
  group_id: string;
  auto_settle_on_reset: boolean;
  allow_any_member_add_expense: boolean;
  require_receipt_over_100: boolean;
  send_cycle_close_reminders: boolean;
  updated_at: string;
}

export type GroupSettingInsert = Pick<GroupSetting, "group_id"> &
  Partial<Omit<GroupSetting, "group_id">>;

export type GroupSettingUpdate = Partial<GroupSetting>;
