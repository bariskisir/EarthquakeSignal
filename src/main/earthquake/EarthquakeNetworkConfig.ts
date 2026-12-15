import type { Types } from '@eneris/push-receiver/dist/client'

export const EARTHQUAKE_NETWORK_PACKAGE_ID = 'com.finazzi.distquake'

export const EARTHQUAKE_NETWORK_FIREBASE_CONFIG = {
  projectId: 'hybrid-bastion-406',
  appId: '1:899482329945:android:e9ac57970038fe35',
  apiKey: 'AIzaSyAMOdMa4wXMaSE2tFvGNaQGumOgUA10q6s',
  messagingSenderId: '899482329945',
  databaseURL: 'https://hybrid-bastion-406.firebaseio.com',
  storageBucket: 'hybrid-bastion-406.appspot.com',
} satisfies Types.FirebaseConfig

export const EARTHQUAKE_NETWORK_REGISTER_URL =
  'https://srv.earthquakenetwork.it/distquake_upload_gcm_regid2.php'

export const EARTHQUAKE_NETWORK_UPDATE_TILE_URL =
  'https://srv.earthquakenetwork.it/distquake_update_tile.php'

export const EARTHQUAKE_NETWORK_UPDATE_LOCATION_URL =
  'https://srv.earthquakenetwork.it/distquake_upload_gcm_latlon.php'

export const FIREBASE_TOPIC_REGISTRATION_BASE_URL =
  'https://fcmregistrations.googleapis.com/v1/projects'

export const createFirebaseTopicMembershipUrl = (
  projectId: string,
  firebaseInstallationId: string,
  topic: string,
  operation: 'subscribe' | 'unsubscribe',
): string =>
  `${FIREBASE_TOPIC_REGISTRATION_BASE_URL}/${encodeURIComponent(projectId)}/registrations/${encodeURIComponent(firebaseInstallationId)}/topicSubscriptions/${encodeURIComponent(topic)}:${operation}`
