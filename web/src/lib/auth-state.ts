export interface LoginActionState {
  email: string;
  formError?: string;
  submissionId: number;
}

export interface SignUpFieldErrors {
  displayName?: string;
  email?: string;
  password?: string;
}

export interface SignUpActionState {
  displayName: string;
  email: string;
  fieldErrors: SignUpFieldErrors;
  formError?: string;
  submissionId: number;
}

export const INITIAL_LOGIN_STATE: LoginActionState = {
  email: "",
  submissionId: 0,
};

export const INITIAL_SIGNUP_STATE: SignUpActionState = {
  displayName: "",
  email: "",
  fieldErrors: {},
  submissionId: 0,
};
