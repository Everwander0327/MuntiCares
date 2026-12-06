-- Support Messenger-style "Unsend" (for everyone) and "Delete for me" (per-user hide)
-- on public.messages while preserving visit-scoped RLS and preventing cross-user tampering.

ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS unsent_at timestamptz,
  ADD COLUMN IF NOT EXISTS deleted_for uuid[] NOT NULL DEFAULT '{}'::uuid[];

CREATE OR REPLACE FUNCTION public.guard_chat_message_participants()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_old_deleted uuid[];
  v_new_deleted uuid[];
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.sender_id IS DISTINCT FROM OLD.sender_id
       OR NEW.receiver_id IS DISTINCT FROM OLD.receiver_id THEN
      RAISE EXCEPTION 'A chat message cannot be reassigned'
        USING ERRCODE = '42501';
    END IF;

    IF v_uid IS NOT NULL THEN
      IF NEW.content IS DISTINCT FROM OLD.content
         OR NEW.message_type IS DISTINCT FROM OLD.message_type
         OR NEW.unsent_at IS DISTINCT FROM OLD.unsent_at THEN
        IF v_uid <> OLD.sender_id THEN
          RAISE EXCEPTION 'Only the sender can modify or unsend this message'
            USING ERRCODE = '42501';
        END IF;
        IF OLD.unsent_at IS NOT NULL AND NEW.unsent_at IS DISTINCT FROM OLD.unsent_at THEN
          RAISE EXCEPTION 'An unsent message cannot be restored'
            USING ERRCODE = '42501';
        END IF;
        IF NEW.unsent_at IS NOT NULL AND OLD.message_type = 'call' THEN
          RAISE EXCEPTION 'Call records cannot be unsent'
            USING ERRCODE = '42501';
        END IF;
      END IF;

      v_old_deleted := COALESCE(OLD.deleted_for, '{}'::uuid[]);
      v_new_deleted := COALESCE(NEW.deleted_for, '{}'::uuid[]);
      IF v_new_deleted IS DISTINCT FROM v_old_deleted THEN
        IF NOT (v_old_deleted <@ v_new_deleted)
           OR EXISTS (
             SELECT 1
             FROM unnest(v_new_deleted) AS u
             WHERE NOT (u = ANY(v_old_deleted))
               AND u <> v_uid
           ) THEN
          RAISE EXCEPTION 'Users can only hide messages for themselves'
            USING ERRCODE = '42501';
        END IF;
      END IF;
    END IF;
  END IF;

  IF NEW.call_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.calls c
    WHERE c.id = NEW.call_id
      AND ((c.caller_id = NEW.sender_id AND c.callee_id = NEW.receiver_id)
        OR (c.caller_id = NEW.receiver_id AND c.callee_id = NEW.sender_id))
  ) THEN
    RAISE EXCEPTION 'The call does not belong to this conversation'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS messages_participant_guard ON public.messages;
CREATE TRIGGER messages_participant_guard
  BEFORE INSERT OR UPDATE ON public.messages
  FOR EACH ROW EXECUTE FUNCTION public.guard_chat_message_participants();

DROP FUNCTION IF EXISTS public.unsend_message(uuid);
CREATE OR REPLACE FUNCTION public.unsend_message(p_message_id bigint)
RETURNS SETOF public.messages
LANGUAGE sql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
  UPDATE public.messages
     SET unsent_at = now(),
         content = '',
         message_type = 'text',
         is_read = true
   WHERE id = p_message_id
     AND sender_id = auth.uid()
     AND unsent_at IS NULL
     AND message_type <> 'call'
  RETURNING *;
$$;

REVOKE ALL ON FUNCTION public.unsend_message(bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.unsend_message(bigint) TO authenticated;

DROP FUNCTION IF EXISTS public.delete_message_for_me(uuid);
CREATE OR REPLACE FUNCTION public.delete_message_for_me(p_message_id bigint)
RETURNS SETOF public.messages
LANGUAGE sql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
  UPDATE public.messages
     SET deleted_for = CASE
           WHEN auth.uid() = ANY(COALESCE(deleted_for, '{}'::uuid[])) THEN COALESCE(deleted_for, '{}'::uuid[])
           ELSE array_append(COALESCE(deleted_for, '{}'::uuid[]), auth.uid())
         END,
         is_read = CASE
           WHEN receiver_id = auth.uid() THEN true
           ELSE is_read
         END
   WHERE id = p_message_id
     AND (sender_id = auth.uid() OR receiver_id = auth.uid())
  RETURNING *;
$$;

REVOKE ALL ON FUNCTION public.delete_message_for_me(bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_message_for_me(bigint) TO authenticated;
