DELETE FROM users; -- Clear any broken users

INSERT INTO users (username, password_hash, full_name, role, facility_name) VALUES 
('chw_demo', '$2b$12$HkOsB.ux7MTk2iy69ADFhuqc5EIdP3WEjNZG3l9Krk9tfhRu9y45W', 'Demo CHW', 'CommunityHealthWorker', 'Tari CHP'),
('dr_demo', '$2b$12$HkOsB.ux7MTk2iy69ADFhuqc5EIdP3WEjNZG3l9Krk9tfhRu9y45W', 'Demo Doctor', 'MedicalOfficer', 'Port Moresby General Hospital'),
('admin_demo', '$2b$12$HkOsB.ux7MTk2iy69ADFhuqc5EIdP3WEjNZG3l9Krk9tfhRu9y45W', 'System Admin', 'SystemAdmin', 'NICTA HQ');