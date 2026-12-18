resource "aws_security_group" "web" {
  name = "web"
}

resource "aws_instance" "app" {
  ami                    = "ami-123"
  vpc_security_group_ids = [aws_security_group.web.id]
}

module "network" {
  source = "./network"
}
