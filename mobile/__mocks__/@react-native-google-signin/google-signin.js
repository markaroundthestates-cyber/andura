// Jest mock for @react-native-google-signin/google-signin (v17 API).
const GoogleSignin = {
  configure: jest.fn(),
  hasPlayServices: jest.fn(() => Promise.resolve(true)),
  signIn: jest.fn(() =>
    Promise.resolve({
      type: 'success',
      data: {
        idToken: 'mock-google-id-token',
        user: { id: 'g1', email: 'test@andura.app', name: 'Test User' },
      },
    }),
  ),
  signOut: jest.fn(() => Promise.resolve(null)),
};

function isSuccessResponse(res) {
  return res != null && res.type === 'success';
}

function isCancelledResponse(res) {
  return res != null && res.type === 'cancelled';
}

const statusCodes = {
  SIGN_IN_CANCELLED: 'SIGN_IN_CANCELLED',
  IN_PROGRESS: 'IN_PROGRESS',
  PLAY_SERVICES_NOT_AVAILABLE: 'PLAY_SERVICES_NOT_AVAILABLE',
};

module.exports = {
  GoogleSignin,
  isSuccessResponse,
  isCancelledResponse,
  statusCodes,
};
