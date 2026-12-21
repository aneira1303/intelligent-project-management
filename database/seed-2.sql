-- Demo data for version 2. Loaded after seed.sql.
USE intelligent_project_management;
INSERT INTO labels (label_id, project_id, name, color) VALUES (1,1,'Backend','#1757ac'),(2,1,'Client request','#8a5a00'),(3,2,'Backend','#1757ac'),(4,2,'Release blocker','#b42f30');
INSERT INTO task_labels (task_id, label_id) SELECT task_id, 4 FROM tasks WHERE task_title IN ('Doctor availability rules','Patient records access','Security review');
INSERT INTO task_labels (task_id, label_id) SELECT task_id, 1 FROM tasks WHERE task_title IN ('Payment gateway integration','Invoice PDF export');
INSERT INTO sprints (sprint_id, project_id, name, goal, start_date, end_date, status, committed_hours, completed_hours, completed_at) VALUES
 (1,2,'Sprint 1','Design approved',DATE_ADD(CURDATE(), INTERVAL -44 DAY),DATE_ADD(CURDATE(), INTERVAL -29 DAY),'Completed',40,40,DATE_ADD(CURDATE(), INTERVAL -29 DAY)),
 (2,2,'Sprint 2','Booking API works',DATE_ADD(CURDATE(), INTERVAL -28 DAY),DATE_ADD(CURDATE(), INTERVAL -8 DAY),'Completed',76,48,DATE_ADD(CURDATE(), INTERVAL -8 DAY)),
 (3,2,'Sprint 3','Finish booking for release',DATE_ADD(CURDATE(), INTERVAL -5 DAY),DATE_ADD(CURDATE(), INTERVAL 8 DAY),'Active',84,0,NULL);
UPDATE tasks SET sprint_id = 1 WHERE task_title IN ('Patient interviews','Clickable prototype');
UPDATE tasks SET sprint_id = 2 WHERE task_title IN ('Appointment database','Booking API');
UPDATE tasks SET sprint_id = 3 WHERE task_title IN ('Calendar screen','SMS and email reminders','Doctor availability rules','App store listing');
UPDATE projects SET billing_rate = 1500 WHERE project_id IN (1,2);
INSERT INTO wiki_pages (page_id, project_id, title, body, version, updated_by, updated_at) VALUES
 (1,2,'Booking rules','## Opening hours\n\nClinics take bookings from 9:00 to 18:00, Monday to Saturday.\n\n## Cancellation\n\nPatients can cancel up to 4 hours before the appointment. Later cancellations need a phone call.\n\n## Overlapping slots\n\nA doctor can have one appointment at a time. Family bookings are the only exception.',1,3,DATE_ADD(CURDATE(), INTERVAL -12 DAY)),
 (2,2,'Release steps','## Before release\n\n1. Run the regression tests.\n2. Finish the security review.\n3. Tell the clinic two days ahead.\n\n## If something breaks\n\nFarhan Khan restores the last version. Allow 15 minutes.',1,5,DATE_ADD(CURDATE(), INTERVAL -6 DAY));
INSERT INTO wiki_versions (page_id, version, title, body, updated_by, updated_at) SELECT page_id, version, title, body, updated_by, updated_at FROM wiki_pages;
INSERT INTO goals (goal_id, title, description, owner_id, due_date, created_at) VALUES (1,'Deliver client work on time','Fewer late releases than last year.',1,DATE_ADD(CURDATE(), INTERVAL 80 DAY),DATE_ADD(CURDATE(), INTERVAL -30 DAY));
INSERT INTO key_results (goal_id, title, project_id, unit, start_value, target_value, current_value) VALUES (1,'Launch the textile portal',1,NULL,0,100,0),(1,'Launch the clinic app',2,NULL,0,100,0),(1,'Client rating',NULL,'of 5',3.5,4.5,4);
INSERT INTO automations (project_id, name, trigger_event, condition_priority, action, action_value) VALUES (2,'Tell me about overdue critical work','task.overdue','Critical','notify_manager','A critical task is overdue');
INSERT INTO change_requests (project_id, title, reason, new_end_date, budget_change, requested_by, created_at) VALUES (2,'Move the release by one week','The clinic added new availability rules after planning.',DATE_ADD(CURDATE(), INTERVAL 19 DAY),40000,3,DATE_ADD(CURDATE(), INTERVAL -1 DAY));
INSERT INTO leave_requests (user_id, start_date, end_date, note, status, created_at) VALUES (9,DATE_ADD(CURDATE(), INTERVAL 5 DAY),DATE_ADD(CURDATE(), INTERVAL 7 DAY),'Family event','Pending',DATE_ADD(CURDATE(), INTERVAL -2 DAY));
UPDATE users SET portrait = CASE email WHEN 'admin@example.com' THEN 'p5' WHEN 'arjun@example.com' THEN 'p2' WHEN 'kavita@example.com' THEN 'p1' WHEN 'priya@example.com' THEN 'p8' WHEN 'imran@example.com' THEN 'p6' WHEN 'rahul@example.com' THEN 'p4'
  WHEN 'sneha@example.com' THEN 'p3' WHEN 'vikram@example.com' THEN 'p9' WHEN 'ananya@example.com' THEN 'p7' WHEN 'farhan@example.com' THEN 'p10' WHEN 'divya@example.com' THEN 'p11' WHEN 'rohan@example.com' THEN 'p12' END
  WHERE portrait IS NULL AND email LIKE '%@example.com';
