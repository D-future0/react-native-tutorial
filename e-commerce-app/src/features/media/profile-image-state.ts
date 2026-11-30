export interface ProfileImageState {
  currentUri: string | null;
  selectedUri: string | null;
}

export function stageProfileImage(
  state: ProfileImageState,
  uri: string,
): ProfileImageState {
  return { ...state, selectedUri: uri };
}

export function confirmProfileImage(
  state: ProfileImageState,
): ProfileImageState {
  return state.selectedUri
    ? { currentUri: state.selectedUri, selectedUri: null }
    : state;
}

export function cancelProfileImage(
  state: ProfileImageState,
): ProfileImageState {
  return { ...state, selectedUri: null };
}
