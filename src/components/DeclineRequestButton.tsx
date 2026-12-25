import React, { ComponentProps, useRef, useState } from "react";
import { Button } from "./Button";
import { JoinRequestSheet } from "./JoinRequestSheet";
import { declineRequest } from "../services/joinRequests";

type Props = {
  requestId: string;
  planTitle: string;
  disabled?: boolean;
  variant?: ComponentProps<typeof Button>["variant"];
  style?: ComponentProps<typeof Button>["style"];
  onDeclined: () => void;
};

export function DeclineRequestButton({
  requestId,
  planTitle,
  disabled,
  variant = "ghost",
  style,
  onDeclined,
}: Props) {
  const [open, setOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const lock = useRef(false);

  const close = () => {
    if (!lock.current) setOpen(false);
  };

  const decline = async (reason: string) => {
    if (lock.current) return;
    lock.current = true;
    setSending(true);
    setError("");
    try {
      await declineRequest(requestId, reason);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Please try again.");
      return;
    } finally {
      lock.current = false;
      setSending(false);
    }
    setOpen(false);
    onDeclined();
  };

  return (
    <>
      <Button
        title="Decline"
        variant={variant}
        disabled={disabled || sending}
        style={style}
        onPress={() => {
          setError("");
          setOpen(true);
        }}
      />
      <JoinRequestSheet
        visible={open}
        intent="decline"
        planTitle={planTitle}
        hostName=""
        placeholder="Add a short reason, or leave this blank"
        sending={sending}
        error={error}
        onSend={(reason) => void decline(reason)}
        onClose={close}
      />
    </>
  );
}
