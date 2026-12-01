/** Topic catalog shown in the profile modal. `value` is what gets stored. */
export const TOPICS = [
  { value: "career_growth", label: "Career growth & promotion" },
  { value: "eng_leadership", label: "Engineering leadership" },
  { value: "people_management", label: "People management" },
  { value: "system_design", label: "System design & architecture" },
  { value: "code_quality", label: "Code quality & reviews" },
  { value: "frontend", label: "Frontend development" },
  { value: "backend", label: "Backend development" },
  { value: "data_ml", label: "Data & machine learning" },
  { value: "product_thinking", label: "Product thinking" },
  { value: "design_ux", label: "Design & UX" },
  { value: "public_speaking", label: "Public speaking & presenting" },
  { value: "communication", label: "Communication & influence" },
  { value: "feedback", label: "Giving & receiving feedback" },
  { value: "work_life", label: "Work-life balance" },
  { value: "onboarding", label: "Navigating the company" },
  { value: "dei", label: "Inclusion & belonging" },
] as const;

export type TopicValue = (typeof TOPICS)[number]["value"];

const labelByValue = new Map<string, string>(TOPICS.map((t) => [t.value, t.label]));

export function topicLabel(value: string): string {
  return labelByValue.get(value) ?? value;
}

export function isKnownTopic(value: string): boolean {
  return labelByValue.has(value);
}
