import { deviceZone } from "./environment";
export const city: Record<string, string> = {
  "Asia/Shanghai": "中国标准时间",
  "Asia/Hong_Kong": "香港",
  "Asia/Taipei": "台北",
  "Asia/Tokyo": "东京",
  "Asia/Seoul": "首尔",
  "Asia/Singapore": "新加坡",
  "Asia/Bangkok": "曼谷",
  "Asia/Dubai": "迪拜",
  "Europe/London": "伦敦",
  "Europe/Paris": "巴黎",
  "Europe/Berlin": "柏林",
  "America/New_York": "纽约",
  "America/Chicago": "芝加哥",
  "America/Los_Angeles": "洛杉矶",
  "Australia/Sydney": "悉尼",
  "Pacific/Auckland": "奥克兰",
  UTC: "协调世界时",
};
export const zones = [
  ...new Set([
    ...Object.keys(city),
    deviceZone(),
    ...(Intl.supportedValuesOf?.("timeZone") ?? []),
  ]),
];
