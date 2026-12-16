import { CreateProjectInput } from "@/schemas/project";

export type FormErrors = Partial<Record<keyof CreateProjectInput, string>>;
