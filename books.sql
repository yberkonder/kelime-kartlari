-- Kitaplarım: Supabase > SQL Editor > New query içine yapıştır ve Run'a bas. Bir kez yeterli.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('books', 'books', false, 52428800, array['application/pdf'])
on conflict (id) do update set public = false, file_size_limit = 52428800, allowed_mime_types = array['application/pdf'];

-- Herkes yalnızca kendi klasöründeki (books/<kendi kimliği>/...) kitapları görür, yükler, siler.
drop policy if exists "own books" on storage.objects;
create policy "own books" on storage.objects
  for all to authenticated
  using (bucket_id = 'books' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'books' and (storage.foldername(name))[1] = auth.uid()::text);
