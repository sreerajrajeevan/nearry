import { AppErrorBoundary } from "../components/AppErrorBoundary";
import { SelfieVerificationScreen } from "../screens/personal/SelfieVerificationScreen";
import { MyRequestsProvider } from "../store/MyRequestsContext";
import { AllOffersScreen } from "../screens/personal/AllOffersScreen";
import { AllTicketsScreen } from "../screens/personal/AllTicketsScreen";
import { PostTicketsScreen } from "../screens/personal/PostTicketsScreen";
import { MyTicketsScreen } from "../screens/personal/MyTicketsScreen";
import { TicketDetailsScreen } from "../screens/personal/TicketDetailsScreen";
import { HostProfileScreen } from "../screens/personal/HostProfileScreen";
import {
  SafetyPrivacyScreen,
  BlockedUsersScreen,
  MyReportsScreen,
  ReportScreen,
  NotificationSettingsScreen,
  DeleteAccountScreen,
  LegalScreen,
} from "../screens/settings/SafetyScreens";
import React from "react";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import { colors } from "../theme";
import { useReducedMotion } from "../store/MotionContext";
import { PersonalStackParamList } from "./types";
import { PersonalTabs } from "./PersonalTabs";
import { PostDetailsScreen } from "../screens/personal/PostDetailsScreen";
import { PlaceDetailsScreen } from "../screens/personal/PlaceDetailsScreen";
import { VenueDetailsScreen } from "../screens/personal/VenueDetailsScreen";
import { EditPostScreen } from "../screens/personal/EditPostScreen";
import { MyPostsScreen } from "../screens/personal/MyPostsScreen";
import { CompleteProfileScreen } from "../screens/personal/CompleteProfileScreen";
import { EditProfileScreen } from "../screens/personal/EditProfileScreen";
import { OfferDetailsScreen } from "../screens/personal/OfferDetailsScreen";
import { BookingPassScreen } from "../screens/personal/BookingPassScreen";
import { PlanGroupScreen } from "../screens/chat/PlanGroupScreen";
import { ConversationScreen } from "../screens/chat/ConversationScreen";
import { NotificationCenterScreen } from "../screens/NotificationCenterScreen";

import { SavedPlansProvider } from "../store/SavedPlansContext";
import { SavedPlansScreen } from "../screens/personal/SavedPlansScreen";

const Stack = createNativeStackNavigator<PersonalStackParamList>();

/** Personal experience: tab bar + pushable detail screens above it. */
export function PersonalStack() {
  const reduced = useReducedMotion();
  return (
    <SavedPlansProvider>
      <MyRequestsProvider>
        <Stack.Navigator
          screenLayout={({ children }) => (
            <AppErrorBoundary>{children}</AppErrorBoundary>
          )}
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: colors.background },
            animation: reduced ? "none" : "slide_from_right",
            animationDuration: 240,
          }}
        >
          <Stack.Screen name="PersonalTabs" component={PersonalTabs} />
          <Stack.Screen name="PostDetails" component={PostDetailsScreen} />
          <Stack.Screen name="HostProfile" component={HostProfileScreen} />
          <Stack.Screen name="AllOffers" component={AllOffersScreen} />
          <Stack.Screen name="PlaceDetails" component={PlaceDetailsScreen} />
          <Stack.Screen name="VenueDetails" component={VenueDetailsScreen} />
          <Stack.Screen name="EditPost" component={EditPostScreen} />
          <Stack.Screen name="MyPosts" component={MyPostsScreen} />
          <Stack.Screen name="SavedPlans" component={SavedPlansScreen} />
          <Stack.Screen name="EditProfile" component={EditProfileScreen} />
          <Stack.Screen
            name="SelfieVerification"
            component={SelfieVerificationScreen}
          />
          <Stack.Screen
            name="CompleteProfile"
            component={CompleteProfileScreen}
          />
          <Stack.Screen name="OfferDetails" component={OfferDetailsScreen} />
          <Stack.Screen name="BookingPass" component={BookingPassScreen} />
          <Stack.Screen name="TicketDetails" component={TicketDetailsScreen} />
          <Stack.Screen name="PostTickets" component={PostTicketsScreen} />
          <Stack.Screen name="MyTickets" component={MyTicketsScreen} />
          <Stack.Screen name="AllTickets" component={AllTicketsScreen} />
          <Stack.Screen name="Conversation" component={ConversationScreen} />
          <Stack.Screen name="PlanGroup" component={PlanGroupScreen} />
          <Stack.Screen
            name="Notifications"
            component={NotificationCenterScreen}
          />
          <Stack.Screen name="SafetyPrivacy" component={SafetyPrivacyScreen} />
          <Stack.Screen name="BlockedUsers" component={BlockedUsersScreen} />
          <Stack.Screen name="MyReports" component={MyReportsScreen} />
          <Stack.Screen name="Report" component={ReportScreen} />
          <Stack.Screen
            name="NotificationSettings"
            component={NotificationSettingsScreen}
          />
          <Stack.Screen name="DeleteAccount" component={DeleteAccountScreen} />
          <Stack.Screen name="Legal" component={LegalScreen} />
        </Stack.Navigator>
      </MyRequestsProvider>
    </SavedPlansProvider>
  );
}
