export interface MemberCalendarConfiguration { enabled: boolean; supabaseUrl: string; publishableKey: string }
export function validateMemberCalendarConfig(raw: unknown): MemberCalendarConfiguration;
