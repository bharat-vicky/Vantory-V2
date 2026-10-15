import type {QuestionEvaluation} from "./types";
export type LearningResult = {
  topicId:string; questionIndex:number; before:number; after:number; change:number|null;
  comparisonNote:string; evaluation:QuestionEvaluation; candidateAnswerText:string; createdAt:string;
};
export type LearningJourney = {
  sessionId:string; targetRole:string; decision:"pending"|"accepted"|"declined";
  items:Array<{topicId:string;title:string;reason:string;practice:string;questionIndex:number;questionText:string;before:number;ready:boolean;result:LearningResult|null}>;
};
