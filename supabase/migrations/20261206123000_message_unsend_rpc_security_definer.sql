-- Run unsend_message and delete_message_for_me as SECURITY DEFINER so authenticated
-- callers do not need direct UPDATE grants on content/message_type/unsent_at/deleted_for
-- (preserving the column-level UPDATE (is_read) lock on public.messages) while still
-- enforcing visit-scoped authorization via public.can_chat_with().

CREATE OR REPLACE FUNCTION public.unsend_message(p_message_id bigint)
RETURNS SETOF public.messages
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  UPDATE public.messages
     SET unsent_at = now(),
         content = '',
         message_type = 'text',
         is_read = true
   WHERE id = p_message_id
     AND auth.uid() IS NOT NULL
     AND sender_id = auth.uid()
     AND public.can_chat_with(receiver_id)
     AND unsent_at IS NULL
     AND message_type <> 'call'
  RETURNING *;
$$;

REVOKE ALL ON FUNCTION public.unsend_message(bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.unsend_message(bigint) TO authenticated;

CREATE OR REPLACE FUNCTION public.delete_message_for_me(p_message_id bigint)
RETURNS SETOF public.messages
LANGUAGE sql
SECURITY DEFINER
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
     AND auth.uid() IS NOT NULL
     AND (
       (sender_id = auth.uid() AND public.can_chat_with(receiver_id))
       OR (receiver_id = auth.uid() AND public.can_chat_with(sender_id))
     )
  RETURNING *;
$$;

REVOKE ALL ON FUNCTION public.delete_message_for_me(bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_message_for_me(bigint) TO authenticated;
