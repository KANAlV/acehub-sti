"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Button } from "flowbite-react";

interface DeleteConfirmationButtonProps {
  isOpen: boolean;
  onConfirm: () => void;
  disabled?: boolean;
  children: ReactNode;
  className?: string;
  nativeButton?: boolean;
}

export default function DeleteConfirmationButton({
  isOpen,
  onConfirm,
  disabled = false,
  children,
  className,
  nativeButton = false,
}: DeleteConfirmationButtonProps) {
  const [confirmCooldown, setConfirmCooldown] = useState(3);

  useEffect(() => {
    if (!isOpen) {
      setConfirmCooldown(3);
      return;
    }

    setConfirmCooldown(3);
    const interval = window.setInterval(() => {
      setConfirmCooldown((seconds) => {
        if (seconds <= 1) {
          window.clearInterval(interval);
          return 0;
        }
        return seconds - 1;
      });
    }, 1000);

    return () => window.clearInterval(interval);
  }, [isOpen]);

  const isWaiting = isOpen && confirmCooldown > 0;
  const buttonContent = isWaiting
    ? `Confirm in ${confirmCooldown}s`
    : children;
  const isDisabled = disabled || isWaiting;
  const responsiveClassName = [
    "max-w-full whitespace-normal text-center leading-tight",
    className,
  ]
    .filter(Boolean)
    .join(" ");

  if (nativeButton) {
    return (
      <button
        type="button"
        onClick={onConfirm}
        disabled={isDisabled}
        className={responsiveClassName}
      >
        {buttonContent}
      </button>
    );
  }

  return (
    <Button
      type="button"
      color="red"
      onClick={onConfirm}
      disabled={isDisabled}
      className={responsiveClassName}
    >
      {buttonContent}
    </Button>
  );
}